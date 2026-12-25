import "server-only";
import { createHash } from "node:crypto";
import { addDays } from "date-fns";
import { z } from "zod";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { domainEvents, invoices, outboundDeals, outboundProposals, outboundProposalTemplates, outboundProspects, signatures, user } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { readSignedId } from "@/server/security/signed";
import { formatMoney } from "@/lib/money";
import { firstNameOf } from "@/lib/outbound";
import { STARTS, bodyInput, cleanChoice, dueAtSigning, fillBody, freshIds, invoiceLines, isExpired, proposalProblem, proposalTotals, type ProposalBody, type ProposalPay } from "@/lib/proposals";
import { savedVars } from "@/lib/saved-details";
import { defineCommand, type CommandContext } from "../_core/command";
import { assertCan, can, systemActor, type Actor } from "../_core/actor";
import { conflict, notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { createCustomerInTx, findDuplicatesTx } from "../customers";
import { createInvoice, invoicePublicUrl, issueInTx } from "../invoices";
import { notifyAboutProspect } from "../notifications";
import { cardAccountFor, startCardCheckout } from "../payments";
import { agencyQuery, assertAgency, getProspect, liveAgency, recordActivity, visitorCtx, type Emit, type Prospect } from "./gate";
import { mainDeal, moveDealTx, setLifecycle } from "./deals";
import { deliverMessage, words, writeTo } from "./messages";
import { proposalUrl } from "./pay-links";
export { proposalUrl };
import { savedOf } from "./saved";

/**
 * Proposals: written here, sent as a link nobody can guess, signed on that page. The page shows exactly the saved
 * proposal, and a signature only counts for the version the person had open.
 */

const R = outboundProposals;
const T = outboundProposalTemplates;
type Row = typeof R.$inferSelect;

const dayIn = (tz: string, d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
/** Changes whenever anything the prospect reads changes. */
const versionOf = (p: Pick<Row, "number" | "company" | "title" | "body" | "validUntil">) => sha([p.number, p.company, p.title, p.validUntil, p.body]);

async function row(tx: Tx, organizationId: string, id: string): Promise<Row> {
  const [p] = await tx.select().from(R).where(and(eq(R.id, id), eq(R.organizationId, organizationId))).for("update");
  if (!p) throw notFound("Proposal");
  return p;
}

/**
 * A signature on a proposal that asks for money makes a real invoice, so somebody who can make invoices decides on that.
 * Others can use what's already agreed: the same terms on this proposal, or in one of the templates.
 */
async function mayAsk(tx: Tx, actor: Actor, pay: ProposalPay | undefined, now?: ProposalPay) {
  const same = (x: ProposalPay | undefined) => x?.percent === pay?.percent && x?.firstMonth === pay?.firstMonth;
  if (!pay || (!pay.percent && !pay.firstMonth) || can(actor, "invoices.create") || same(now)) return;
  const saved = await tx.select({ body: T.body }).from(T).where(eq(T.organizationId, actor.organizationId));
  if (!saved.some((t) => same(t.body.pay))) throw precondition("Someone who can make invoices has to choose what's paid when they sign. They can also save it in a template for you.");
}

// ---- Writing ----

const title = z.string().trim().min(1, "Give it a title").max(160);
export const saveProposal = defineCommand({
  name: "outbound.saveProposal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid().optional(), prospectId: z.uuid(), title, body: bodyInput, validUntil: z.union([z.iso.date(), z.literal(""), z.null()]).transform((v) => v || null) }),
  run: async ({ tx, actor }, { id, prospectId, ...v }) => {
    await assertAgency(tx, actor);
    if (id) {
      const p = await row(tx, actor.organizationId, id);
      if (p.status === "signed") throw precondition("It's signed, so it can't be changed. Make a copy to agree something new.");
      const problem = p.status === "sent" ? proposalProblem(v) : null;
      if (problem) throw precondition(`${problem}. They can already open this one.`);
      await mayAsk(tx, actor, v.body.pay, p.body.pay);
      await tx.update(R).set(v).where(eq(R.id, id));
      return { id };
    }
    await mayAsk(tx, actor, v.body.pay);
    const who = await getProspect(tx, actor, prospectId);
    const [r] = await tx.insert(R).values({ organizationId: actor.organizationId, number: await nextNumber(tx, actor.organizationId, "proposal"), prospectId: who.id, company: who.company, ownerId: actor.userId, ...v }).returning({ id: R.id });
    return r;
  },
});

export const copyProposal = defineCommand({
  name: "outbound.copyProposal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const p = await row(tx, actor.organizationId, id);
    if (!p.prospectId) throw precondition("That prospect was deleted.");
    const [r] = await tx.insert(R).values({ organizationId: actor.organizationId, number: await nextNumber(tx, actor.organizationId, "proposal"), prospectId: p.prospectId, company: p.company, title: p.title, body: freshIds(p.body), ownerId: actor.userId }).returning({ id: R.id });
    return r;
  },
});

export const deleteProposal = defineCommand({
  name: "outbound.deleteProposal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const p = await row(tx, actor.organizationId, id);
    if (p.status === "signed") throw precondition("A signed proposal is your record of what was agreed, so it can't be deleted.");
    await tx.delete(R).where(eq(R.id, id));
  },
});

/** From now on they can open and sign it, and their deal is at the proposal stage with this price on it. */
async function openUp(ctx: Pick<CommandContext, "tx" | "emit"> & { actor: Pick<Actor, "organizationId" | "userId"> }, p: Row, prospectId: string, sent: boolean) {
  const { tx, actor } = ctx;
  const t = proposalTotals(p.body, []);
  await setLifecycle(ctx, prospectId, "proposal", { setupFeeCents: t.once.subtotal, monthlyCents: t.monthly.subtotal });
  const deal = await mainDeal(tx, actor.organizationId, prospectId);
  await tx.update(R).set({ status: "sent", sentAt: new Date(), closedAt: null, declineReason: null, firstOpenedAt: null, dealId: deal?.id ?? null }).where(eq(R.id, p.id));
  await recordActivity(tx, actor, prospectId, { kind: "proposal", title: sent ? `Proposal sent: ${p.title}` : `Proposal ready to share: ${p.title}`, link: `/outbound/proposals/${p.id}` });
  await ctx.emit({ type: "outbound.proposal_sent", entityType: "outbound_prospect", entityId: prospectId, payload: { proposalId: p.id } });
}

/**
 * A workflow makes one from a template and opens it up, so {{proposal_link}} in the next message has somewhere to go.
 * Anything left to fill in stops it: nobody reads this one over first.
 */
export async function proposalFromTemplate(ctx: { tx: Tx; actor: Pick<Actor, "organizationId" | "userId">; emit: Emit }, org: { name: string; timezone: string }, who: Prospect, v: { templateId: string; days: number }, now: Date): Promise<string> {
  const { tx, actor } = ctx;
  const own = await templateOf(tx, actor.organizationId, v.templateId);
  const [me] = actor.userId ? await tx.select({ name: user.name }).from(user).where(eq(user.id, actor.userId)) : [];
  const { title, body } = fillBody(own.title, freshIds(own.body), wordsFor(who, me?.name ?? org.name, await savedOf(tx, actor.organizationId)));
  const problem = proposalProblem({ title, body });
  if (problem) throw precondition(`${problem}.`);
  const today = dayIn(org.timezone, now);
  const [same] = await tx.select().from(R).where(and(eq(R.organizationId, actor.organizationId), eq(R.prospectId, who.id), eq(R.status, "sent"), eq(R.title, title))).orderBy(desc(R.sentAt)).limit(1);
  if (same && !isExpired(same, today)) return "No new proposal. They can still sign the one they have";
  const [p] = await tx.insert(R).values({ organizationId: actor.organizationId, number: await nextNumber(tx, actor.organizationId, "proposal"), prospectId: who.id, company: who.company, ownerId: actor.userId, title, body, validUntil: dayIn(org.timezone, addDays(now, v.days)) }).returning();
  await openUp(ctx, p, who.id, false);
  return `Proposal ready: ${title}`;
}

/**
 * Sends it by email or text, or only opens the link so it can be shared by hand. Either way the deal moves to the
 * proposal stage with this price on it.
 */
const release = defineCommand({
  name: "outbound.sendProposal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), message: z.object(words).nullable() }),
  run: async (ctx, { id, message }) => {
    const { tx, actor } = ctx;
    await assertAgency(tx, actor);
    const p = await row(tx, actor.organizationId, id);
    if (p.status === "signed") throw precondition("They've already signed it.");
    if (!p.prospectId) throw precondition("That prospect was deleted.");
    const problem = proposalProblem(p);
    if (problem) throw precondition(`${problem}.`);
    const [o] = await tx.execute<{ timezone: string }>(sql`select timezone from organizations where id = ${actor.organizationId}`);
    if (p.validUntil && p.validUntil < dayIn(o.timezone)) throw precondition("Its last day has passed. Pick a later one first.");
    const url = proposalUrl(p.id);
    if (message && !message.body.includes(url)) throw precondition("Leave the link in your message, so they can open it.");
    const queued = message ? await writeTo(ctx, p.prospectId, { ...message, source: "proposal" }) : null;
    if (p.status !== "sent") await openUp(ctx, p, p.prospectId, !!message);
    return { url, messageId: queued?.id ?? null };
  },
});
export async function sendProposal(actor: Actor, raw: Parameters<typeof release.orThrow>[1]) {
  const { url, messageId } = await release.orThrow(actor, raw);
  return { url, ...(messageId ? await deliverMessage(messageId) : { status: "shared", error: null }) };
}

export const withdrawProposal = defineCommand({
  name: "outbound.withdrawProposal",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const p = await row(tx, actor.organizationId, id);
    if (p.status !== "sent") throw precondition("Only a proposal they can still sign can be taken back.");
    await tx.update(R).set({ status: "withdrawn", closedAt: new Date() }).where(eq(R.id, id));
    if (p.prospectId) await recordActivity(tx, actor, p.prospectId, { kind: "proposal", title: `Proposal taken back: ${p.title}`, link: `/outbound/proposals/${id}` });
  },
});

/** The invoice for a signed proposal, for the customer they already are or a new one. */
async function billFor(ctx: CommandContext, p: Row, who: { phone: string | null; samePhone: boolean; sms: boolean; email: boolean }, firstMonth: boolean) {
  const { tx, actor } = ctx;
  const s = p.signed!;
  const lines = invoiceLines(p.body, s.chosen, firstMonth);
  if (!lines.length) throw precondition("Nothing is due once. Include the first month.");
  // Addresses from old lists aren't always real ones, and that mustn't stop somebody from signing.
  const email = z.email().safeParse(s.email).data ?? null;
  const [same] = (await findDuplicatesTx(tx, actor.organizationId, { email, phone: who.samePhone ? who.phone : null })).filter((d) => d.kind === "customer");
  const names = (s.contactName ?? "").split(/\s+/);
  const customer = same ?? (await createCustomerInTx(ctx, { type: "commercial", companyName: s.company.slice(0, 120), firstName: names[0]?.slice(0, 80) || null, lastName: names.slice(1).join(" ").slice(0, 80) || null, email, phone: who.phone?.slice(0, 40) ?? null, smsOptIn: who.sms, emailOptIn: who.email }));
  const inv = await createInvoice.inTx(ctx, {
    customerId: customer.id,
    items: lines.map((i) => ({ serviceId: null, name: i.monthly ? `${i.name}, first month`.slice(0, 200) : i.name, description: i.details, quantity: i.quantity, unitPriceCents: i.cents, taxRateBps: p.body.taxBps || null })),
    notes: `From proposal ${p.number}, signed ${p.closedAt ? dayIn(actor.timezone, p.closedAt) : ""}.`,
  });
  await tx.update(R).set({ invoiceId: inv.id }).where(eq(R.id, p.id));
  return inv;
}

/** Turns a signed proposal into a draft invoice, for the customer it matches or a new one. */
export const invoiceProposal = defineCommand({
  name: "outbound.invoiceProposal",
  permission: "invoices.create",
  input: z.object({ id: z.uuid(), firstMonth: z.boolean() }),
  run: async (ctx, { id, firstMonth }) => {
    const { tx, actor } = ctx;
    assertCan(actor, "leads.edit");
    await assertAgency(tx, actor);
    const p = await row(tx, actor.organizationId, id);
    if (p.status !== "signed" || !p.signed) throw precondition("It isn't signed yet.");
    if (p.invoiceId) throw conflict("It already has an invoice.");
    const who = p.prospectId ? await getProspect(tx, actor, p.prospectId) : null;
    const inv = await billFor(ctx, p, { phone: who?.phone ?? null, samePhone: true, sms: !who?.dndSms, email: !who?.dndEmail }, firstMonth);
    if (p.prospectId) await recordActivity(tx, actor, p.prospectId, { kind: "client", title: `Draft invoice ${inv.number} made from the proposal`, link: `/invoices/${inv.id}` });
    return inv;
  },
});

// ---- Templates ----

export const listProposalTemplates = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) => tx.select({ id: T.id, name: T.name }).from(T).where(eq(T.organizationId, actor.organizationId)).orderBy(asc(T.name)).limit(100));

/** Saves this proposal's words and prices to start others from. The same name replaces the old one. */
export const saveProposalTemplate = defineCommand({
  name: "outbound.saveProposalTemplate",
  permission: "leads.edit",
  input: z.object({ name: z.string().trim().min(1, "Name the template").max(100), title, body: bodyInput }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    await mayAsk(tx, actor, v.body.pay);
    const mine = await tx.select({ id: T.id, name: T.name }).from(T).where(eq(T.organizationId, actor.organizationId));
    const same = mine.find((t) => t.name.toLowerCase() === v.name.toLowerCase());
    if (same) await tx.update(T).set(v).where(eq(T.id, same.id));
    else if (mine.length >= 100) throw precondition("You have 100 templates. Delete one first.");
    else await tx.insert(T).values({ organizationId: actor.organizationId, ...v });
    return { replaced: Boolean(same) };
  },
});
export const deleteProposalTemplate = defineCommand({
  name: "outbound.deleteProposalTemplate",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await tx.delete(T).where(and(eq(T.id, id), eq(T.organizationId, actor.organizationId)));
  },
});

export async function templateOf(tx: Tx, organizationId: string, id: string) {
  const [t] = await tx.select().from(T).where(and(eq(T.id, id), eq(T.organizationId, organizationId)));
  if (!t) throw notFound("Proposal template");
  return t;
}
/** What a template's words are filled in with. */
const wordsFor = (p: Prospect, me: string, saved: Awaited<ReturnType<typeof savedOf>>) => ({ company: p.company, first_name: firstNameOf(p.contactName), city: p.city, my_name: me, ...savedVars(saved) });

/** What a new proposal starts with: a saved template or a ready-made one, with this prospect's details filled in. */
export const startProposal = (actor: Actor, prospectId: string, from: string | undefined) =>
  agencyQuery(actor, "leads.edit", async (tx) => {
    const p = await getProspect(tx, actor, prospectId);
    const [own] = from && z.uuid().safeParse(from).success ? await tx.select().from(T).where(and(eq(T.id, from), eq(T.organizationId, actor.organizationId))) : [];
    const ready = STARTS.find((s) => s.key === from);
    const start = own ? { title: own.title, body: freshIds(own.body) } : ready ? { title: ready.title, body: ready.make() } : { title: "Proposal for {{company}}", body: null };
    const [tax] = await tx.execute<{ name: string; rate_bps: number }>(sql`select name, rate_bps from tax_rates where organization_id = ${actor.organizationId} and is_default and active limit 1`);
    const body: ProposalBody = start.body ?? { sections: [], items: [], taxBps: 0, taxName: "", months: 0, terms: "" };
    if (!own && tax) Object.assign(body, { taxBps: Math.min(5000, tax.rate_bps), taxName: tax.name.slice(0, 40) });
    return { prospect: p, ...fillBody(start.title, body, wordsFor(p, actor.userName, await savedOf(tx, actor.organizationId))) };
  });

// ---- Reading ----

export const listProposals = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) =>
    tx
      .select({ id: R.id, number: R.number, prospectId: R.prospectId, company: R.company, title: R.title, status: R.status, validUntil: R.validUntil, body: R.body, signed: R.signed, sentAt: R.sentAt, firstOpenedAt: R.firstOpenedAt, closedAt: R.closedAt, createdAt: R.createdAt, owner: user.name })
      .from(R)
      .leftJoin(user, eq(user.id, R.ownerId))
      .where(eq(R.organizationId, actor.organizationId))
      .orderBy(desc(R.createdAt))
      .limit(300),
  );

export const prospectProposals = (tx: Tx, actor: Pick<Actor, "organizationId">, prospectId: string) =>
  tx.select({ id: R.id, number: R.number, title: R.title, status: R.status, validUntil: R.validUntil, firstOpenedAt: R.firstOpenedAt, createdAt: R.createdAt }).from(R).where(and(eq(R.organizationId, actor.organizationId), eq(R.prospectId, prospectId))).orderBy(desc(R.createdAt)).limit(20);

export const proposalDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [r] = await tx
      .select({ p: R, prospect: outboundProspects, signature: { signerName: signatures.signerName, imageData: signatures.imageData, signedAt: signatures.signedAt, ip: signatures.ip }, invoice: bill, owner: user.name })
      .from(R)
      .leftJoin(outboundProspects, eq(outboundProspects.id, R.prospectId))
      .leftJoin(signatures, eq(signatures.id, R.signatureId))
      .leftJoin(invoices, eq(invoices.id, R.invoiceId))
      .leftJoin(user, eq(user.id, R.ownerId))
      .where(and(eq(R.id, id), eq(R.organizationId, actor.organizationId)));
    if (!r) throw notFound("Proposal");
    return { ...r, money: r.invoice ? moneyLeft(r.p, r.invoice) : null, url: proposalUrl(id) };
  });

// ---- What the prospect sees and does ----

async function open(token: string) {
  const id = readSignedId("proposal", token);
  if (!id) return null;
  const db = systemDb() as unknown as Tx;
  const [r] = await db.select({ p: R, email: outboundProspects.email, phone: outboundProspects.phone, contactName: outboundProspects.contactName, signature: { signerName: signatures.signerName, imageData: signatures.imageData, signedAt: signatures.signedAt }, owner: user.name }).from(R).leftJoin(outboundProspects, eq(outboundProspects.id, R.prospectId)).leftJoin(signatures, eq(signatures.id, R.signatureId)).leftJoin(user, eq(user.id, R.ownerId)).where(eq(R.id, id));
  if (!r || r.p.status === "draft" || (!r.p.prospectId && r.p.status !== "signed")) return null;
  const org = await liveAgency(db, r.p.organizationId);
  return org ? { ...r, org } : null;
}

/** How the invoice from a proposal stands, and what's still due of what they agreed to pay right away. */
const bill = { id: invoices.id, number: invoices.number, status: invoices.status, total: invoices.totalCents, paid: invoices.amountPaidCents, dueDate: invoices.dueDate, token: invoices.publicToken };
type Bill = { status: string; total: number; paid: number };
function moneyLeft(p: Pick<Row, "signed">, i: Bill) {
  if (i.status === "draft" || i.status === "void") return null;
  const left = Math.max(0, i.total - i.paid);
  return { now: Math.min(left, Math.max(0, (p.signed?.dueCents ?? 0) - i.paid)), left, paid: i.paid };
}
async function billOf(p: Row) {
  if (p.status !== "signed" || !p.invoiceId || !p.signed?.dueCents) return null;
  const [i] = await systemDb().select(bill).from(invoices).where(and(eq(invoices.id, p.invoiceId), eq(invoices.organizationId, p.organizationId)));
  const m = i && moneyLeft(p, i);
  return m ? { ...m, token: i.token, dueDate: i.dueDate } : null;
}

/** Card payment for what's due at signing. The amount comes from the signed proposal and its invoice, never from the browser. */
export async function payProposal(token: string) {
  const f = await open(token);
  const b = f && (await billOf(f.p));
  if (!f || !b) throw notFound("Payment");
  if (!b.now) throw precondition("This is already paid. Reload the page.");
  return startCardCheckout(b.token, 0, { saveCard: false, part: { amountCents: b.now, backTo: proposalUrl(f.p.id) } });
}

export async function publicProposal(token: string) {
  const f = await open(token);
  if (!f) return null;
  const { p, org } = f;
  const b = await billOf(p);
  const status = isExpired(p, dayIn(org.timezone)) ? ("expired" as const) : (p.status as "sent" | "signed" | "declined" | "withdrawn");
  // Taken back means taken back: the words and prices aren't sent to the browser any more.
  const body: ProposalBody = status === "withdrawn" ? { sections: [], items: [], taxBps: 0, taxName: "", months: 0, terms: "" } : p.body;
  return {
    status, body, version: versionOf(p), number: p.number, title: status === "withdrawn" ? "" : p.title, company: p.company, contactName: f.contactName, owner: f.owner, sentAt: p.sentAt, validUntil: p.validUntil, chosen: p.signed?.chosen ?? [],
    signature: status === "signed" ? f.signature : null,
    canPay: cardAccountFor(org) !== null,
    bill: b && { now: b.now, left: b.left, paid: b.paid, dueDate: b.dueDate, url: invoicePublicUrl(b.token) },
    org: { id: org.id, name: org.name, phone: org.phone, email: org.email, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl, timezone: org.timezone, currency: org.currency },
  };
}
export type PublicProposal = NonNullable<Awaited<ReturnType<typeof publicProposal>>>;

const tell = (p: Row, title: string, body: string) => (p.ownerId ? notifyAboutProspect(p.organizationId, p.prospectId, p.ownerId, "leads.edit", { type: "outbound.proposal", title, body, link: `/outbound/proposals/${p.id}` }).catch((e) => console.error(e)) : undefined);

/** Their browser showed it for a few seconds. Mail scanners fetch links too, but they don't stay and read. */
export async function proposalOpened(token: string) {
  const f = await open(token);
  if (!f || f.p.status !== "sent" || !f.p.prospectId) return;
  const { p, org } = f;
  const now = new Date();
  const first = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const [r] = await tx.update(R).set({ firstOpenedAt: now }).where(and(eq(R.id, p.id), sql`${R.firstOpenedAt} is null`)).returning({ id: R.id });
    await tx.update(R).set({ opens: sql`${R.opens} + 1`, lastOpenedAt: now }).where(eq(R.id, p.id));
    if (!r) return false;
    await recordActivity(tx, { organizationId: org.id, userId: null }, p.prospectId!, { kind: "proposal", title: `Opened the proposal: ${p.title}`, link: `/outbound/proposals/${p.id}` });
    await visitorCtx(tx, org.id).emit({ type: "outbound.proposal_opened", entityType: "outbound_prospect", entityId: p.prospectId!, payload: { proposalId: p.id } });
    return true;
  });
  if (!first) return;
  scheduleEventProcessing();
  await tell(p, `${p.company} is reading your proposal`, p.title);
}

const signInput = z.object({
  version: z.string().max(80),
  chosen: z.array(z.string().max(12)).max(40),
  signerName: z.string().trim().min(2, "Type your full name").max(120),
  signatureImage: z.string().max(200_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, "Draw your signature"),
  agree: z.literal(true, { error: "Tick the box to agree" }),
});

/** Locks the proposal and makes sure it can still be answered, and that it's the one they were reading. */
async function answerable(tx: Tx, id: string, organizationId: string, timezone: string, version: string | null) {
  const p = await row(tx, organizationId, id);
  if (p.status === "signed") throw conflict("This proposal is already signed.");
  if (p.status !== "sent" || !p.prospectId || isExpired(p, dayIn(timezone))) throw precondition("This proposal can't be answered any more. Ask us for a new one.");
  if (version !== null && version !== versionOf(p)) throw conflict("This proposal changed since you opened it. Reload the page and read it again before you sign.");
  return p;
}

export async function signProposal(token: string, raw: z.input<typeof signInput>, meta: { ip: string | null; userAgent: string | null }) {
  const v = signInput.parse(raw);
  const f = await open(token);
  if (!f) throw notFound("Proposal");
  const { org } = f;
  let due = 0;
  const p = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const p = await answerable(tx, f.p.id, org.id, org.timezone, v.version);
    const ctx = visitorCtx(tx, org.id);
    const chosen = cleanChoice(p.body, v.chosen);
    due = dueAtSigning(p.body, chosen).now;
    const t = proposalTotals(p.body, chosen);
    const [s] = await tx
      .insert(signatures)
      .values({ organizationId: org.id, entityType: "outbound_proposal", entityId: p.id, signerName: v.signerName, signerEmail: f.email, imageData: v.signatureImage, documentHash: sha([versionOf(p), chosen]), ip: meta.ip, userAgent: meta.userAgent })
      .returning({ id: signatures.id });
    const now = new Date();
    const signed = { chosen, company: p.company, contactName: f.contactName ?? v.signerName, email: f.email, onceCents: t.once.total, monthlyCents: t.monthly.total, ...(due ? { dueCents: due } : {}) };
    await tx.update(R).set({ status: "signed", closedAt: now, firstOpenedAt: p.firstOpenedAt ?? now, signatureId: s.id, signed }).where(eq(R.id, p.id));
    await recordActivity(tx, ctx.actor, p.prospectId!, { kind: "proposal", title: `Signed the proposal: ${p.title}`, detail: `Signed by ${v.signerName}`, link: `/outbound/proposals/${p.id}` });
    const values = { setupFeeCents: t.once.subtotal, monthlyCents: t.monthly.subtotal };
    const [deal] = p.dealId ? await tx.select().from(outboundDeals).where(and(eq(outboundDeals.id, p.dealId), eq(outboundDeals.organizationId, org.id))) : [];
    if (deal) {
      await tx.update(outboundDeals).set(values).where(eq(outboundDeals.id, deal.id));
      await moveDealTx(ctx, deal, { status: "won" });
    } else await setLifecycle(ctx, p.prospectId!, "won", values);
    await ctx.emit({ type: "outbound.proposal_signed", entityType: "outbound_prospect", entityId: p.prospectId!, payload: { proposalId: p.id } });
    if (due) {
      // They agreed to pay now, so the invoice is real right away. Only an email address decides who they already are:
      // a shared phone number must not show one customer's details to another. Signing doesn't switch on texts or emails.
      const mine: CommandContext = { tx, actor: systemActor(org), emit: ctx.emit };
      const inv = await billFor(mine, { ...p, signed, closedAt: now }, { phone: f.phone, samePhone: false, sms: false, email: false }, p.body.pay!.firstMonth);
      await issueInTx(mine, inv.id);
      await recordActivity(tx, ctx.actor, p.prospectId!, { kind: "client", title: `Invoice ${inv.number} made from the proposal`, detail: `${formatMoney(due, org.currency)} was due at signing.`, link: `/invoices/${inv.id}` });
    }
    return p;
  });
  scheduleEventProcessing();
  await tell(p, `${p.company} signed your proposal`, `${p.title}. Signed by ${v.signerName}.${due ? ` ${formatMoney(due, org.currency)} is due now.` : ""}`);
}

/** Money came in on an invoice made from a proposal. Workflows hear about it once, when what was due is all there. */
export async function proposalPaid(organizationId: string, invoiceId: string, amountCents: number) {
  return withSystemTenant({ organizationId, userId: null }, async (tx) => {
    const [p] = await tx.select().from(R).where(and(eq(R.invoiceId, invoiceId), eq(R.organizationId, organizationId))).for("update");
    const org = p?.prospectId ? await liveAgency(tx, organizationId) : null;
    if (!org) return false;
    const ctx = visitorCtx(tx, organizationId);
    await recordActivity(tx, ctx.actor, p.prospectId!, { kind: "client", title: `Paid ${formatMoney(amountCents, org.currency)} for the proposal`, detail: p.title, link: `/invoices/${invoiceId}` });
    const [i] = await tx.select(bill).from(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.organizationId, organizationId)));
    if (i.paid < Math.min(i.total, p.signed?.dueCents ?? i.total)) return true;
    const [told] = await tx.select({ id: domainEvents.id }).from(domainEvents).where(and(eq(domainEvents.organizationId, organizationId), eq(domainEvents.type, "outbound.proposal_paid"), sql`${domainEvents.payload}->>'proposalId' = ${p.id}`)).limit(1);
    if (!told) await ctx.emit({ type: "outbound.proposal_paid", entityType: "outbound_prospect", entityId: p.prospectId!, payload: { proposalId: p.id } });
    return true;
  });
}

export async function declineProposal(token: string, reason: string) {
  const f = await open(token);
  if (!f) throw notFound("Proposal");
  const { org } = f;
  const why = reason.replace(/\s+/g, " ").trim().slice(0, 500) || null;
  const p = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const p = await answerable(tx, f.p.id, org.id, org.timezone, null);
    await tx.update(R).set({ status: "declined", closedAt: new Date(), declineReason: why }).where(eq(R.id, p.id));
    // The deal stays open: turning down a price is often where the talking starts.
    await recordActivity(tx, { organizationId: org.id, userId: null }, p.prospectId!, { kind: "proposal", title: `Turned down the proposal: ${p.title}`, detail: why, link: `/outbound/proposals/${p.id}` });
    await visitorCtx(tx, org.id).emit({ type: "outbound.proposal_declined", entityType: "outbound_prospect", entityId: p.prospectId!, payload: { proposalId: p.id } });
    return p;
  });
  scheduleEventProcessing();
  await tell(p, `${p.company} turned down your proposal`, why ?? "They didn't say why.");
}

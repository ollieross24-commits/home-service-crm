import "server-only";
import { z } from "zod";
import { and, desc, eq, gt, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { invoices, organizations, outboundOrders, outboundPayRequests, outboundProspects } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { HOLD_MINUTES, MAX_PRICE, MIN_CHARGE, orderSum, type OrderLine } from "@/lib/shop";
import { readSignedId } from "@/server/security/signed";
import { paymentProvider } from "@/server/integrations/payments";
import { can, type Actor } from "../_core/actor";
import { defineCommand } from "../_core/command";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { cardAccountFor } from "../payments";
import { agencyQuery, assertAgency, getProspect, liveAgency, recordActivity, visitorCtx, type Emit } from "./gate";
import { plainName } from "./intake";
import { deliverMessage, orgOf, words, writeTo } from "./messages";
import { buyerEmail, letGo, payPage } from "./orders";
import { payPath, payUrl } from "./pay-links";
import { shopFace, taxOn } from "./shop";

/**
 * Asking a prospect for an amount by link. Paying it goes through an order, so the receipt, the invoice, the books and
 * refunds work the way they do for the shop. The amount is only ever read from here, never from a browser.
 */
const A = outboundPayRequests;
const O = outboundOrders;
type Request = typeof A.$inferSelect;
export type RequestState = "open" | "paid" | "canceled";
const LIST = "/outbound/shop?tab=requests";

async function own(tx: Tx, actor: Pick<Actor, "organizationId">, id: string): Promise<Request> {
  const [r] = await tx.select().from(A).where(and(eq(A.id, id), eq(A.organizationId, actor.organizationId))).for("update");
  if (!r) throw notFound("Request");
  return r;
}
/** Asking for money takes the same right as collecting it. */
export function mayAsk(actor: Actor) {
  if (!can(actor, "payments.collect")) throw precondition("Someone who can take payments has to do this.");
}

/** Writes a request down. The amount was checked by whoever calls. */
async function writeRequest(tx: Tx, actor: Pick<Actor, "organizationId" | "userId">, org: typeof organizations.$inferSelect, prospectId: string, v: { what: string; cents: number; taxable: boolean; note: string | null }): Promise<Request> {
  const taxBps = taxOn(org, { taxable: v.taxable });
  const sum = orderSum([{ productId: "", name: v.what, unitCents: v.cents, quantity: 1, taxBps }], null, 0);
  const [r] = await tx.insert(A).values({ organizationId: org.id, prospectId, what: v.what, note: v.note, currency: org.currency, amountCents: v.cents, taxBps, taxCents: sum.taxCents, totalCents: sum.totalCents, createdBy: actor.userId }).returning();
  await recordActivity(tx, actor, prospectId, { kind: "order", title: `Asked for ${formatMoney(r.totalCents, r.currency)}: ${r.what}`, link: LIST });
  return r;
}

/** From a workflow. Asking twice for the same thing makes no second request while the first is open. Null then. */
export async function requestFromWorkflow(ctx: { tx: Tx; actor: Pick<Actor, "organizationId" | "userId">; emit: Emit }, prospectId: string, v: { what: string; cents: number; taxable: boolean }): Promise<Request | null> {
  const { tx, actor } = ctx;
  const org = await orgOf(tx, actor.organizationId);
  const [open] = await tx.select({ id: A.id }).from(A).where(and(eq(A.organizationId, org.id), eq(A.prospectId, prospectId), eq(A.status, "open"), eq(A.what, v.what), eq(A.amountCents, v.cents))).limit(1);
  if (open) return null;
  const r = await writeRequest(tx, actor, org, prospectId, { ...v, note: null });
  await tx.update(A).set({ sentAt: new Date() }).where(eq(A.id, r.id));
  await ctx.emit({ type: "outbound.pay_asked", entityType: "outbound_prospect", entityId: prospectId, payload: { requestId: r.id } });
  return r;
}

export const askToPay = defineCommand({
  name: "outbound.askToPay",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), what: z.string().trim().min(2, "Say what it's for").max(120), amount: z.string().trim().max(20), taxable: z.boolean(), note: z.string().trim().max(500).default("") }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    mayAsk(actor);
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const cents = parseMoneyToCents(v.amount) ?? 0;
    const bad = cents < MIN_CHARGE ? "It has to be at least $0.50" : cents > MAX_PRICE ? "That's more than one request can ask for" : null;
    if (bad) throw invalid(bad, { amount: [bad] });
    const p = await getProspect(tx, actor, v.prospectId);
    const r = await writeRequest(tx, actor, org, p.id, { what: v.what, cents, taxable: v.taxable, note: v.note || null });
    return { id: r.id, url: payUrl(r.id) };
  },
});

const share = defineCommand({
  name: "outbound.sendPayRequest",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), message: z.object(words).nullable() }),
  run: async (ctx, { id, message }) => {
    const { tx, actor } = ctx;
    await assertAgency(tx, actor);
    mayAsk(actor);
    const r = await own(tx, actor, id);
    if (r.status !== "open") throw precondition(r.status === "paid" ? "They've already paid it." : "It's canceled. Ask again with a new one.");
    if (message && !message.body.includes(payUrl(id))) throw precondition("Leave the link in your message, so they can pay.");
    const queued = message ? await writeTo(ctx, r.prospectId, { ...message, source: "manual" }) : null;
    if (!r.sentAt) {
      await tx.update(A).set({ sentAt: new Date() }).where(eq(A.id, id));
      await ctx.emit({ type: "outbound.pay_asked", entityType: "outbound_prospect", entityId: r.prospectId, payload: { requestId: id } });
    }
    return queued?.id ?? null;
  },
});
/** By email or text, or without a message when somebody copies the link to share it by hand. */
export async function sendPayRequest(actor: Actor, raw: Parameters<typeof share.orThrow>[1]) {
  const messageId = await share.orThrow(actor, raw);
  return messageId ? deliverMessage(messageId) : { status: "shared", error: null as string | null };
}

const cancel = defineCommand({
  name: "outbound.cancelPayRequest",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    mayAsk(actor);
    const r = await own(tx, actor, id);
    if (r.status !== "open") throw precondition(r.status === "paid" ? "They've already paid it. To give the money back, refund it on the invoice." : "It's already canceled.");
    await tx.update(A).set({ status: "canceled", closedAt: new Date() }).where(eq(A.id, id));
    await recordActivity(tx, actor, r.prospectId, { kind: "order", title: `Took back the request for ${formatMoney(r.totalCents, r.currency)}: ${r.what}`, link: LIST });
    return r.organizationId;
  },
});
/** Nobody can start to pay it any more. False when somebody has the payment page open and it couldn't be closed. */
export async function cancelPayRequest(actor: Actor, id: string): Promise<{ closed: boolean }> {
  const organizationId = await cancel.orThrow(actor, { id });
  const open = await paying(systemDb() as unknown as Tx, organizationId, id, new Date());
  const shut = await Promise.all(open.map((o) => letGo(o)));
  return { closed: shut.every(Boolean) };
}

/** Payment pages that can still be paid, and payments that are being looked into. */
const paying = (tx: Tx, organizationId: string, requestId: string, now: Date) => tx.select().from(O).where(and(eq(O.organizationId, organizationId), eq(O.requestId, requestId), eq(O.status, "pending"), gt(O.expiresAt, now)));
const inDoubt = async (tx: Tx, organizationId: string, requestId: string) =>
  (await tx.select({ id: O.id }).from(O).where(and(eq(O.organizationId, organizationId), eq(O.requestId, requestId), ne(O.status, "paid"), isNotNull(O.problem))).limit(1)).length > 0;

// ---- What the team sees ----

const paidOrder = sql<{ id: string; number: number; paidAt: string } | null>`(select json_build_object('id', o.id, 'number', o.number, 'paidAt', o.paid_at) from outbound_orders o where o.request_id = "outbound_pay_requests"."id" and o.organization_id = "outbound_pay_requests"."organization_id" and o.status = 'paid' order by o.paid_at limit 1)`;
const shown = { id: A.id, what: A.what, totalCents: A.totalCents, currency: A.currency, status: A.status, createdAt: A.createdAt, openedAt: A.openedAt, order: paidOrder };

export async function prospectRequests(tx: Tx, organizationId: string, prospectId: string) {
  const rows = await tx.select(shown).from(A).where(and(eq(A.organizationId, organizationId), eq(A.prospectId, prospectId))).orderBy(desc(A.createdAt)).limit(20);
  const [org] = await tx.select().from(organizations).where(eq(organizations.id, organizationId));
  return { rows: rows.map((r) => ({ ...r, url: payUrl(r.id) })), canCharge: cardAccountFor(org) !== null, chargesTax: taxOn(org, { taxable: true }) !== null };
}

/** Everything that's waiting to be paid, newest first, and then the latest ones that are settled. */
export const listPayRequests = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const mine = eq(A.organizationId, actor.organizationId);
    const rows = await tx
      .select({ ...shown, prospectId: A.prospectId, name: outboundProspects.contactName, company: outboundProspects.company })
      .from(A)
      .innerJoin(outboundProspects, and(eq(outboundProspects.id, A.prospectId), eq(outboundProspects.organizationId, A.organizationId)))
      .where(mine)
      .orderBy(desc(sql`${A.status} = 'open'`), desc(A.createdAt))
      .limit(100);
    const [open] = await tx.select({ n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${A.totalCents}), 0)::bigint`.mapWith(Number) }).from(A).where(and(mine, eq(A.status, "open")));
    return { rows: rows.map((r) => ({ ...r, url: payUrl(r.id) })), open };
  });

// ---- The page behind the link ----

const goodEmail = (raw: string | null) => buyerEmail.safeParse(raw ?? "").data ?? null;

async function behind(token: string) {
  const id = readSignedId("pay", token);
  if (!id) return null;
  const db = systemDb() as unknown as Tx;
  const [f] = await db.select({ r: A, p: outboundProspects }).from(A).innerJoin(outboundProspects, and(eq(outboundProspects.id, A.prospectId), eq(outboundProspects.organizationId, A.organizationId))).where(eq(A.id, id));
  const org = f ? await liveAgency(db, f.r.organizationId) : null;
  return f && org ? { db, org, ...f } : null;
}

export async function publicPayRequest(token: string) {
  const f = await behind(token);
  if (!f) return null;
  const { db, org, r, p } = f;
  const [paid] = r.status === "paid" ? await db.select({ at: O.paidAt, back: invoices.amountRefundedCents }).from(O).leftJoin(invoices, eq(invoices.id, O.invoiceId)).where(and(eq(O.organizationId, org.id), eq(O.requestId, r.id), eq(O.status, "paid"))).orderBy(O.paidAt).limit(1) : [];
  const state = paid && (paid.back ?? 0) >= r.totalCents ? "refunded" : r.status === "open" && (await inDoubt(db, org.id, r.id)) ? "checking" : (r.status as RequestState);
  return {
    org: { ...shopFace(org), email: org.email },
    state: state as RequestState | "refunded" | "checking",
    what: r.what, note: r.note, amountCents: r.amountCents, taxCents: r.taxCents, totalCents: r.totalCents, currency: r.currency,
    paidAt: paid?.at ?? null,
    // The link can be passed on, so it says that something is missing and never what's on file.
    needs: { name: plainName(p.contactName).length < 2, email: !goodEmail(p.email) },
    canPay: Boolean(cardAccountFor(org) && paymentProvider().createOrderCheckout),
  };
}

/** The first time somebody looks at it. */
export async function payRequestOpened(token: string) {
  const f = await behind(token);
  if (!f || f.r.openedAt || f.r.status !== "open") return;
  await withSystemTenant({ organizationId: f.org.id, userId: null }, async (tx) => {
    const [r] = await tx.update(A).set({ openedAt: new Date() }).where(and(eq(A.id, f.r.id), eq(A.organizationId, f.org.id), isNull(A.openedAt))).returning();
    if (r) await recordActivity(tx, visitorCtx(tx, f.org.id).actor, r.prospectId, { kind: "order", title: `Opened the request to pay ${formatMoney(r.totalCents, r.currency)}`, detail: r.what, link: LIST });
  });
}

const BUSY = "Someone is already paying this, or a payment just went through. Wait a minute, then open this link again.";
/** Longer than it takes to open a payment page. One that never got an address can't have been paid. */
const OPENING = 2 * 60_000;

/** Stripe's page for this request. Starting again closes the page from the last try, so nobody pays twice. */
export async function payRequest(token: string, raw: { name?: string; email?: string } = {}, now = new Date()): Promise<{ url: string }> {
  const f = await behind(token);
  if (!f) throw notFound("Request");
  const name = plainName(plainName(f.p.contactName).length >= 2 ? f.p.contactName : raw.name);
  const onFile = goodEmail(f.p.email);
  const email = onFile ? { success: true as const, data: onFile } : buyerEmail.safeParse(raw.email ?? "");
  const wrong: Record<string, string[]> = { ...(name.length < 2 ? { name: ["Enter your name"] } : {}), ...(email.success ? {} : { email: [email.error.issues[0].message] }) };
  if (!email.success || Object.keys(wrong).length) throw invalid(Object.values(wrong)[0][0], wrong);

  await f.db.update(O).set({ expiresAt: now }).where(and(eq(O.organizationId, f.org.id), eq(O.requestId, f.r.id), eq(O.status, "pending"), isNull(O.checkoutRef), gt(O.expiresAt, now), lt(O.createdAt, new Date(now.getTime() - OPENING))));
  for (const o of await paying(f.db, f.org.id, f.r.id, now)) await letGo(o, now);

  const { order, org, account } = await withSystemTenant({ organizationId: f.org.id, userId: null }, async (tx) => {
    const org = await liveAgency(tx, f.org.id);
    if (!org) throw notFound("Request");
    // Locked, so two people with the same link are served one after the other.
    const [r] = await tx.select().from(A).where(and(eq(A.id, f.r.id), eq(A.organizationId, org.id))).for("update");
    if (!r) throw notFound("Request");
    if (r.status !== "open") throw conflict(r.status === "paid" ? "This is already paid. Thank you." : `${org.name} took this request back, so there's nothing to pay.`);
    if ((await paying(tx, org.id, r.id, now)).length || (await inDoubt(tx, org.id, r.id))) throw conflict(BUSY);
    const acct = cardAccountFor(org);
    if (!acct || !paymentProvider().createOrderCheckout) throw precondition("Card payments aren't switched on yet. Please get in touch instead.");
    const line: OrderLine = { productId: r.id, name: r.what, unitCents: r.amountCents, quantity: 1, taxBps: r.taxBps };
    const [order] = await tx
      .insert(O)
      .values({
        organizationId: org.id, requestId: r.id, lines: [line], currency: r.currency, itemsCents: r.amountCents, taxCents: r.taxCents, totalCents: r.totalCents,
        name, email: email.data, phone: normalizePhone(f.p.phone), company: plainName(f.p.company, 120) || null, prospectId: r.prospectId, providerAccount: acct.account, expiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
      })
      .returning();
    return { order, org, account: acct.account };
  });
  return payPage(order, f.r.what, `Payment to ${org.name}${order.taxCents ? `, including ${formatMoney(order.taxCents, order.currency)} tax` : ""}`, account, payPath(f.r.id));
}

import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { noteExport } from "../history/exports";
import { affiliateCommissions, affiliateDays, affiliatePayouts, affiliatePrograms, affiliateReferrals, affiliates, clientAccounts, clientPlans, organizations, outboundBookingTypes, outboundPages, outboundProspects } from "@/server/db/schema";
import { CODE, DEFAULT_TERMS, TARGET_PATH, termsText, type AffiliateStatus, type AffiliateTarget, type AffiliateTerms } from "@/lib/affiliates";
import { appUrl } from "@/lib/app-url";
import { clientState } from "@/lib/client-templates";
import { toCsv } from "@/lib/csv";
import { isIsoDay } from "@/lib/dates";
import { parseMoneyToCents } from "@/lib/money";
import { slugify } from "@/lib/utils";
import { longId, readSignedId, signId } from "@/server/security/signed";
import { rateLimit } from "@/server/security/rate-limit";
import type { Actor } from "../_core/actor";
import { conflict, invalid, notFound, precondition } from "../_core/errors";
import { guard } from "../clients";
import { notifyMembersWithPermission } from "../notifications";
import { isLiveAgency } from "../outbound/gate";
import { plainName } from "../outbound/intake";
import { lockCommissions, syncCommissions } from "./sync";

/**
 * Affiliates: people who send clients to the agency for a commission. They get a link, Squall remembers who used it,
 * and each payment a client they sent makes turns into commission. Squall works out what's owed. It never moves the
 * money: the agency pays people itself and records it here.
 *
 * Reading and changing needs the same two things as selling accounts (see `guard` in domain/clients), because these
 * numbers come from the same Stripe account.
 */
const P = affiliatePrograms;
const A = affiliates;
const R = affiliateReferrals;
const C = affiliateCommissions;
const O = affiliatePayouts;

type Affiliate = typeof A.$inferSelect;
type Program = typeof P.$inferSelect;

const money = (label: string, min: number, max = 1_000_000_00) =>
  z.string().trim().transform((v, ctx) => {
    const c = parseMoneyToCents(v);
    if (c === null || c < min || c > max) {
      ctx.addIssue({ code: "custom", message: `Enter ${label} as an amount, like 100` });
      return z.NEVER;
    }
    return c;
  });
const whole = (min: number, max: number, msg: string) => z.coerce.number({ message: msg }).int(msg).min(min, msg).max(max, msg);
const text = (max: number) => z.string().trim().max(max).default("").transform((v) => v || null);

const termsInput = z
  .object({ kind: z.enum(["percent", "fixed"]), percent: z.string().trim().default(""), amount: z.string().trim().default(""), payments: z.string().trim().default("") })
  .transform((v, ctx): AffiliateTerms => {
    const bad = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    const percent = Number(v.percent);
    const cents = parseMoneyToCents(v.amount);
    if (v.kind === "percent" && (!Number.isInteger(percent) || percent < 1 || percent > 100)) return bad("Enter a percent from 1 to 100");
    if (v.kind === "fixed" && (!cents || cents < 100 || cents > 1_000_000)) return bad("Enter an amount from $1 to $10,000");
    const payments = v.payments === "" ? null : Number(v.payments);
    if (payments !== null && (!Number.isInteger(payments) || payments < 1 || payments > 120)) return bad("Enter how many payments count, from 1 to 120");
    return { kind: v.kind, percent: v.kind === "percent" ? percent : DEFAULT_TERMS.percent, cents: v.kind === "fixed" ? cents! : DEFAULT_TERMS.cents, payments };
  });

// ---------- The program ----------

const getProgram = async (organizationId: string): Promise<Program | null> => (await systemDb().select().from(P).where(eq(P.organizationId, organizationId)))[0] ?? null;

/** Every public page an affiliate's link could lead to right now. */
async function targetChoices(organizationId: string) {
  const db = systemDb();
  const [plans, pages, bookings] = await Promise.all([
    db.select({ id: clientPlans.id, name: clientPlans.name, slug: clientPlans.slug }).from(clientPlans).where(and(eq(clientPlans.organizationId, organizationId), eq(clientPlans.selfServe, true), isNull(clientPlans.archivedAt))).orderBy(asc(clientPlans.priceCents)),
    db.select({ id: outboundPages.id, name: outboundPages.name, slug: outboundPages.slug }).from(outboundPages).where(and(eq(outboundPages.organizationId, organizationId), eq(outboundPages.live, true))).orderBy(asc(outboundPages.name)),
    db.select({ id: outboundBookingTypes.id, name: outboundBookingTypes.name, slug: outboundBookingTypes.slug }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.organizationId, organizationId), eq(outboundBookingTypes.active, true))).orderBy(asc(outboundBookingTypes.name)),
  ]);
  const as = (kind: AffiliateTarget["kind"]) => (x: { id: string; name: string; slug: string }) => ({ kind, ...x });
  return [...plans.map(as("plan")), ...pages.map(as("page")), ...bookings.map(as("booking"))];
}
type Choice = Awaited<ReturnType<typeof targetChoices>>[number];

/** The program's chosen pages that still work, in the agency's order. */
const liveTargets = (p: Pick<Program, "targets">, choices: Choice[]) => p.targets.flatMap((t) => choices.find((c) => c.kind === t.kind && c.id === t.id) ?? []);

const linksOf = (code: string, targets: Choice[]) => targets.map((t, i) => ({ label: t.name, kind: t.kind, url: `${appUrl()}/a/${code}${i === 0 ? "" : `/${TARGET_PATH[t.kind]}/${t.slug}`}` }));

const programInput = z.object({
  terms: termsInput,
  holdDays: whole(0, 180, "Hold commissions for 0 to 180 days"),
  cookieDays: whole(1, 365, "Remember visitors for 1 to 365 days"),
  targets: z.array(z.object({ kind: z.enum(["plan", "page", "booking"]), id: z.uuid() })).min(1, "Choose at least one page for links to lead to").max(20),
  open: z.boolean(),
  intro: text(600),
  rules: text(5000),
});

export async function saveProgram(actor: Actor, raw: z.input<typeof programInput>) {
  await guard(actor);
  const v = programInput.parse(raw);
  const choices = await targetChoices(actor.organizationId);
  if (liveTargets(v, choices).length !== v.targets.length) throw invalid("One of those pages isn't live any more. Take it off and save again.");
  const old = await getProgram(actor.organizationId);
  if (old) await withSystemTenant(actor, (tx) => tx.update(P).set(v).where(eq(P.id, old.id)));
  else await withSystemTenant(actor, (tx) => tx.insert(P).values({ organizationId: actor.organizationId, ...v, slug: `${slugify(actor.organizationName).slice(0, 40) || "affiliates"}-${crypto.randomUUID().slice(0, 4)}` }));
}

// ---------- People ----------

async function own(actor: Actor, id: string): Promise<Affiliate> {
  const [a] = await systemDb().select().from(A).where(and(eq(A.id, id), eq(A.organizationId, actor.organizationId)));
  if (!a) throw notFound("Affiliate");
  return a;
}

async function freeCode(name: string) {
  const base = slugify(name).slice(0, 24).replace(/-+$/, "");
  const first = CODE.test(base) ? base : `via-${crypto.randomUUID().slice(0, 5)}`;
  for (const code of [first, `${first}-${crypto.randomUUID().slice(0, 4)}`]) {
    const [taken] = await systemDb().select({ id: A.id }).from(A).where(eq(A.code, code));
    if (!taken) return code;
  }
  return `via-${crypto.randomUUID().slice(0, 12)}`;
}

const affiliateInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Enter their name").max(80),
  company: text(120),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter their email")),
  phone: text(40),
  code: z.string().trim().toLowerCase().default("").refine((v) => !v || CODE.test(v), "Use 3 to 40 letters, numbers and dashes in the link"),
  /** Null: the program's own deal. */
  terms: termsInput.nullable(),
  payTo: text(200),
  note: text(1000),
});

/** Adds somebody, or changes their details. People they already brought in keep the deal they came with. */
export async function saveAffiliate(actor: Actor, raw: z.input<typeof affiliateInput>) {
  await guard(actor);
  const { id, code: typed, ...v } = affiliateInput.parse(raw);
  const db = systemDb();
  if (!(await getProgram(actor.organizationId))) throw precondition("Set up the program first.");
  const old = id ? await own(actor, id) : null;
  const [twin] = await db.select({ id: A.id }).from(A).where(and(eq(A.organizationId, actor.organizationId), eq(A.email, v.email)));
  if (twin && twin.id !== id) throw conflict("Someone with that email is already on your list.");
  if (typed && typed !== old?.code) {
    const [taken] = await db.select({ id: A.id }).from(A).where(eq(A.code, typed));
    if (taken) throw invalid("That link is taken. Try another one.", { code: ["That link is taken"] });
  }
  if (old) {
    await withSystemTenant(actor, (tx) => tx.update(A).set({ ...v, ...(typed ? { code: typed } : {}), ...(v.payTo !== old.payTo ? { payToChangedAt: null } : {}) }).where(eq(A.id, old.id)));
    return { id: old.id };
  }
  const now = new Date();
  const code = typed || (await freeCode(v.name));
  const [a] = await withSystemTenant(actor, (tx) => tx.insert(A).values({ organizationId: actor.organizationId, ...v, code, status: "active", approvedAt: now }).returning({ id: A.id }));
  return a;
}

/** Paused people's links stop counting. Clients they already brought in keep earning for them. */
export async function setAffiliateStatus(actor: Actor, id: string, status: Exclude<AffiliateStatus, "pending">) {
  await guard(actor);
  const a = await own(actor, id);
  if (!["active", "paused", "declined"].includes(status)) throw invalid("Choose what to do");
  if (status === "declined" && a.status !== "pending") throw precondition("They're already in. Pause them instead.");
  await withSystemTenant(actor, (tx) => tx.update(A).set({ status, ...(status === "active" && !a.approvedAt ? { approvedAt: new Date() } : {}) }).where(eq(A.id, a.id)));
  return { name: a.name };
}

/** Removes somebody who never earned anything. Money records are kept, so anyone else is paused instead. */
export async function removeAffiliate(actor: Actor, id: string) {
  await guard(actor);
  const a = await own(actor, id);
  const [c] = await systemDb().select({ id: C.id }).from(C).where(eq(C.affiliateId, a.id)).limit(1);
  const [o] = await systemDb().select({ id: O.id }).from(O).where(eq(O.affiliateId, a.id)).limit(1);
  if (c || o) throw precondition("They've earned commission, so their record stays. Pause them instead.");
  await withSystemTenant(actor, (tx) => tx.delete(A).where(eq(A.id, a.id)));
}

const portalPurpose = (version: number) => `affiliate:${version}`;
const portalUrl = (a: Pick<Affiliate, "id" | "keyVersion">) => `${appUrl()}/p/affiliate/${signId(portalPurpose(a.keyVersion), a.id)}`;

/** Gives their private page a new address. The old one stops working. */
export async function newPortalLink(actor: Actor, id: string) {
  await guard(actor);
  const a = await own(actor, id);
  await withSystemTenant(actor, (tx) => tx.update(A).set({ keyVersion: sql`${A.keyVersion} + 1` }).where(eq(A.id, a.id)));
  return { url: portalUrl({ id: a.id, keyVersion: a.keyVersion + 1 }) };
}

// ---------- Who brought in whom ----------

/** Says by hand who brought a client in, or takes that away. Only payments from now on follow it. */
export async function setReferrer(actor: Actor, clientAccountId: string, affiliateId: string | null) {
  await guard(actor);
  const db = systemDb();
  const [acct] = await db.select().from(clientAccounts).where(and(eq(clientAccounts.id, z.uuid().parse(clientAccountId)), eq(clientAccounts.organizationId, actor.organizationId)));
  if (!acct) throw notFound("Client");
  const [old] = await db.select().from(R).where(and(eq(R.clientAccountId, acct.id), isNull(R.endedAt)));
  if (old?.affiliateId === affiliateId || (!old && !affiliateId)) return;
  const a = affiliateId ? await own(actor, affiliateId) : null;
  if (a && a.status !== "active") throw precondition(`${a.name} isn't active.`);
  const program = await getProgram(actor.organizationId);
  // The old credit is closed, not changed: what was paid until now stays with whoever had it.
  await db.transaction(async (tx) => {
    const now = new Date();
    if (old) await tx.update(R).set({ endedAt: now }).where(eq(R.id, old.id));
    if (a && program) await tx.insert(R).values({ organizationId: actor.organizationId, affiliateId: a.id, clientAccountId: acct.id, prospectId: acct.prospectId, via: "manual", terms: a.terms ?? program.terms, createdAt: now });
  });
}

// ---------- Money ----------

const amountInput = z.object({ affiliateId: z.uuid(), amount: z.string().trim(), note: z.string().trim().min(2, "Say what it's for").max(200) });

/** An amount added by hand: a bonus, or a client who pays outside Squall. A minus takes money off. */
export async function addAmount(actor: Actor, raw: z.input<typeof amountInput>) {
  await guard(actor);
  const v = amountInput.parse(raw);
  const a = await own(actor, v.affiliateId);
  const minus = v.amount.startsWith("-") || v.amount.startsWith("−");
  const cents = money("the amount", 1).parse(v.amount.replace(/^[-−]/, "")) * (minus ? -1 : 1);
  const now = new Date();
  await withSystemTenant(actor, (tx) => tx.insert(C).values({ organizationId: actor.organizationId, affiliateId: a.id, kind: "manual", note: v.note, fullCents: cents, cents, earnedAt: now, availableAt: now }));
}

/** Cancels one commission that hasn't been paid out, or brings it back. */
export async function voidCommission(actor: Actor, id: string, reason: string | null) {
  await guard(actor);
  await withSystemTenant(actor, async (tx) => {
    await lockCommissions(tx as never);
    const [c] = await tx.select().from(C).where(and(eq(C.id, z.uuid().parse(id)), eq(C.organizationId, actor.organizationId)));
    if (!c) throw notFound("Commission");
    if (c.payoutId) throw precondition("That one was already paid out. Add an amount with a minus to take it back.");
    await tx.update(C).set(reason === null ? { voidedAt: null, voidReason: null } : { voidedAt: new Date(), voidReason: reason.trim().slice(0, 200) || null }).where(eq(C.id, c.id));
  });
}

const payoutInput = z.object({
  affiliateId: z.uuid(),
  /** What the page showed. If a refund came in since, nothing is recorded. */
  cents: z.number().int().positive("There's nothing to pay yet"),
  paidOn: z.string().refine(isIsoDay, "Choose the day you paid"),
  method: text(60),
  reference: text(120),
});

/** Records money the agency sent, covering everything owed to that person right now. */
export async function recordPayout(actor: Actor, raw: z.input<typeof payoutInput>, now = new Date()) {
  await guard(actor);
  const v = payoutInput.parse(raw);
  const a = await own(actor, v.affiliateId);
  return withSystemTenant(actor, async (tx) => {
    await lockCommissions(tx as never);
    const due = await tx.select({ id: C.id, cents: C.cents }).from(C).where(and(eq(C.affiliateId, a.id), isNull(C.payoutId), isNull(C.voidedAt), sql`${C.availableAt} <= ${now.toISOString()}::timestamptz`));
    const total = due.reduce((n, c) => n + c.cents, 0);
    if (total !== v.cents) throw precondition("The amount changed since you opened this. Close it and check again before you pay.");
    const [o] = await tx.insert(O).values({ organizationId: actor.organizationId, affiliateId: a.id, cents: total, paidOn: v.paidOn, method: v.method, reference: v.reference, createdBy: actor.userId }).returning({ id: O.id });
    await tx.update(C).set({ payoutId: o.id }).where(inArray(C.id, due.map((c) => c.id)));
    return { id: o.id, name: a.name };
  });
}

/** Recorded by mistake: the commissions in it are owed again. */
export async function undoPayout(actor: Actor, id: string) {
  await guard(actor);
  await withSystemTenant(actor, async (tx) => {
    await lockCommissions(tx as never);
    const gone = await tx.delete(O).where(and(eq(O.id, z.uuid().parse(id)), eq(O.organizationId, actor.organizationId))).returning({ id: O.id });
    if (!gone.length) throw notFound("Payout");
  });
}

const sums = (now: Date) => {
  const live = sql`${C.voidedAt} is null`;
  const at = sql`${now.toISOString()}::timestamptz`;
  return {
    earned: sql<number>`coalesce(sum(${C.cents}) filter (where ${live}), 0)::int`,
    due: sql<number>`coalesce(sum(${C.cents}) filter (where ${live} and ${C.payoutId} is null and ${C.availableAt} <= ${at}), 0)::int`,
    held: sql<number>`coalesce(sum(${C.cents}) filter (where ${live} and ${C.payoutId} is null and ${C.availableAt} > ${at}), 0)::int`,
    paid: sql<number>`coalesce(sum(${C.cents}) filter (where ${live} and ${C.payoutId} is not null), 0)::int`,
  };
};
const NONE = { earned: 0, due: 0, held: 0, paid: 0 };

// ---------- Pages ----------

const PAYING = ["active", "past_due"];

export async function affiliatesOverview(actor: Actor, now = new Date()) {
  await guard(actor);
  // Stripe is asked at most every ten minutes. Without it the page still opens on what's already known.
  let stripeError = false;
  if (await rateLimit("affiliate-sync", 1, 600))
    await syncCommissions(now).catch((e) => {
      console.error("affiliate commission sync failed", e);
      stripeError = true;
    });
  const db = systemDb();
  const org = actor.organizationId;
  const [program, choices, people, totals, brought, visits, payouts] = await Promise.all([
    getProgram(org),
    targetChoices(org),
    db.select().from(A).where(eq(A.organizationId, org)).orderBy(desc(A.createdAt)),
    db.select({ id: C.affiliateId, ...sums(now) }).from(C).where(eq(C.organizationId, org)).groupBy(C.affiliateId),
    db
      .select({ id: R.affiliateId, people: sql<number>`count(*)::int`, clients: sql<number>`count(${R.clientAccountId})::int`, paying: sql<number>`count(*) filter (where ${inArray(organizations.billingStatus, PAYING)})::int` })
      .from(R)
      .leftJoin(clientAccounts, eq(clientAccounts.id, R.clientAccountId))
      .leftJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId))
      .where(and(eq(R.organizationId, org), isNull(R.endedAt)))
      .groupBy(R.affiliateId),
    db.select({ id: affiliateDays.affiliateId, n: sql<number>`sum(${affiliateDays.visits})::int` }).from(affiliateDays).where(eq(affiliateDays.organizationId, org)).groupBy(affiliateDays.affiliateId),
    db.select({ o: O, name: A.name }).from(O).innerJoin(A, eq(A.id, O.affiliateId)).where(eq(O.organizationId, org)).orderBy(desc(O.paidOn), desc(O.createdAt)).limit(200),
  ]);
  const rows = people.map((a) => {
    const t = totals.find((x) => x.id === a.id) ?? { ...NONE };
    const b = brought.find((x) => x.id === a.id);
    return { id: a.id, name: a.name, company: a.company, email: a.email, status: a.status as AffiliateStatus, pitch: a.pitch, payTo: a.payTo, payToChangedAt: a.payToChangedAt, createdAt: a.createdAt, visits: visits.find((x) => x.id === a.id)?.n ?? 0, people: b?.people ?? 0, clients: b?.clients ?? 0, paying: b?.paying ?? 0, earned: t.earned, due: t.due, held: t.held, paid: t.paid };
  });
  return {
    program: program && { ...program, joinUrl: `${appUrl()}/affiliates/${program.slug}`, dealText: termsText(program.terms), brokenLinks: liveTargets(program, choices).length === 0 },
    choices,
    people: rows,
    /** Someone who owes money back after a refund doesn't make the others owed less. */
    dueCents: rows.reduce((n, r) => n + Math.max(0, r.due), 0),
    heldCents: rows.reduce((n, r) => n + r.held, 0),
    paidCents: rows.reduce((n, r) => n + r.paid, 0),
    payouts: payouts.map(({ o, name }) => ({ id: o.id, affiliateId: o.affiliateId, name, cents: o.cents, paidOn: o.paidOn, method: o.method, reference: o.reference })),
    stripeError,
  };
}

/** Names for the "Brought in by" menus. */
export async function activeAffiliates(actor: Actor) {
  await guard(actor);
  return systemDb().select({ id: A.id, name: A.name }).from(A).where(and(eq(A.organizationId, actor.organizationId), eq(A.status, "active"))).orderBy(asc(A.name));
}

/** Who brought in each client, by client account. */
export async function referrersOf(actor: Actor) {
  await guard(actor);
  const rows = await systemDb().select({ accountId: R.clientAccountId, id: A.id, name: A.name }).from(R).innerJoin(A, eq(A.id, R.affiliateId)).where(and(eq(R.organizationId, actor.organizationId), isNull(R.endedAt), sql`${R.clientAccountId} is not null`));
  return new Map(rows.map((r) => [r.accountId!, { id: r.id, name: r.name }]));
}

async function referralRows(affiliateId: string, now: Date) {
  const rows = await systemDb()
    .select({
      r: R,
      prospect: { id: outboundProspects.id, company: outboundProspects.company, stage: outboundProspects.stage },
      org: { name: organizations.name, status: organizations.billingStatus, trialEndsAt: organizations.trialEndsAt, suspendedAt: organizations.suspendedAt },
      startedAt: clientAccounts.startedAt,
      accountId: clientAccounts.id,
      earned: sql<number>`(select coalesce(sum(c.cents), 0) from affiliate_commissions c where c.referral_id = "affiliate_referrals"."id" and c.voided_at is null)::int`,
    })
    .from(R)
    .leftJoin(outboundProspects, eq(outboundProspects.id, R.prospectId))
    .leftJoin(clientAccounts, eq(clientAccounts.id, R.clientAccountId))
    .leftJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId))
    .where(eq(R.affiliateId, affiliateId))
    .orderBy(desc(R.createdAt))
    .limit(500);
  return rows.map((x) => ({
    id: x.r.id,
    at: x.r.createdAt,
    ended: !!x.r.endedAt,
    via: x.r.via,
    deal: termsText(x.r.terms),
    prospect: x.prospect?.id ? x.prospect : null,
    client: x.accountId && x.org ? { name: x.org.name, state: clientState({ status: x.org.status, suspended: !!x.org.suspendedAt, started: !!x.startedAt, trialEndsAt: x.org.trialEndsAt }, now) } : null,
    earned: x.earned,
  }));
}

export async function affiliateDetail(actor: Actor, id: string, now = new Date()) {
  await guard(actor);
  const a = await own(actor, z.uuid().safeParse(id).success ? id : "00000000-0000-0000-0000-000000000000");
  const db = systemDb();
  const [program, choices, [totals], people, commissions, payouts, [v]] = await Promise.all([
    getProgram(actor.organizationId),
    targetChoices(actor.organizationId),
    db.select(sums(now)).from(C).where(eq(C.affiliateId, a.id)),
    referralRows(a.id, now),
    db.select({ c: C, client: organizations.name }).from(C).leftJoin(R, eq(R.id, C.referralId)).leftJoin(clientAccounts, eq(clientAccounts.id, R.clientAccountId)).leftJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId)).where(eq(C.affiliateId, a.id)).orderBy(desc(C.earnedAt), desc(C.createdAt)).limit(300),
    db.select().from(O).where(eq(O.affiliateId, a.id)).orderBy(desc(O.paidOn), desc(O.createdAt)).limit(200),
    db.select({ n: sql<number>`coalesce(sum(${affiliateDays.visits}), 0)::int` }).from(affiliateDays).where(eq(affiliateDays.affiliateId, a.id)),
  ]);
  return {
    affiliate: { ...a, status: a.status as AffiliateStatus },
    dealText: termsText(a.terms ?? program?.terms ?? DEFAULT_TERMS),
    programTerms: program?.terms ?? DEFAULT_TERMS,
    portalUrl: portalUrl(a),
    links: program ? linksOf(a.code, liveTargets(program, choices)) : [],
    totals: totals ?? NONE,
    visits: v?.n ?? 0,
    people,
    commissions: commissions.map(({ c, client }) => ({ id: c.id, kind: c.kind, client, note: c.note, paidCents: c.paidCents, cents: c.cents, earnedAt: c.earnedAt, availableAt: c.availableAt, voided: !!c.voidedAt, voidReason: c.voidReason, paidOut: !!c.payoutId })),
    payouts,
  };
}

/** Every payout, for the agency's books. */
export async function exportPayouts(actor: Actor) {
  await guard(actor);
  const rows = await systemDb().select({ o: O, a: A }).from(O).innerJoin(A, eq(A.id, O.affiliateId)).where(eq(O.organizationId, actor.organizationId)).orderBy(asc(O.paidOn), asc(O.createdAt));
  await noteExport(actor, "affiliate_payouts", rows.length);
  return toCsv([["Paid on", "Name", "Company", "Email", "Amount (CAD)", "How", "Reference"], ...rows.map(({ o, a }) => [o.paidOn, a.name, a.company, a.email, (o.cents / 100).toFixed(2), o.method, o.reference])]);
}

// ---------- What anyone can reach ----------

const liveOrg = async (id: string) => {
  const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, id));
  return o && isLiveAgency(o) ? o : null;
};

/** The page people ask to join from. Null while it's switched off. */
export async function publicProgram(slug: string) {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const [p] = await systemDb().select().from(P).where(and(eq(P.slug, slug), eq(P.open, true)));
  const org = p ? await liveOrg(p.organizationId) : null;
  return p && org ? { organizationId: org.id, name: org.name, logoUrl: org.logoUrl, intro: p.intro, rules: p.rules, deal: termsText(p.terms), holdDays: p.holdDays, cookieDays: p.cookieDays } : null;
}

const applyInput = z.object({
  name: z.string().transform((v) => plainName(v)).pipe(z.string().min(2, "Enter your name")),
  company: z.string().default("").transform((v) => plainName(v, 120) || null),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter your email")),
  phone: z.string().trim().max(40).default("").transform((v) => v || null),
  pitch: z.string().trim().max(1000).default("").transform((v) => v || null),
  agreed: z.literal(true, "Tick the box to agree to the rules"),
});

/** Somebody asks to join. The answer is the same whether or not they're on the list, so nobody can check who is. */
export async function askToJoin(slug: string, raw: z.input<typeof applyInput>) {
  const p = await publicProgram(slug);
  if (!p) throw notFound("Page");
  const { agreed: _agreed, ...v } = applyInput.parse(raw);
  const db = systemDb();
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(A).where(and(eq(A.organizationId, p.organizationId), eq(A.status, "pending")));
  if (n >= 500) throw precondition(`Too many people are waiting for an answer right now. Contact ${p.name} instead.`);
  const [row] = await db.insert(A).values({ organizationId: p.organizationId, ...v, code: await freeCode(v.name), agreedAt: new Date() }).onConflictDoNothing().returning({ id: A.id });
  if (row) await notifyMembersWithPermission(p.organizationId, "settings.billing", { type: "affiliate.news", title: `${v.name} wants to be an affiliate`, body: "Nothing they send counts until you say yes.", link: `/outbound/affiliates/${row.id}` });
}

/**
 * Where an affiliate's link leads, and whether to remember who sent the visitor. A paused person's link still opens
 * the page, it just doesn't count for them.
 */
export async function followAffiliate(code: string, path: string[], count: boolean) {
  if (!CODE.test(code)) return null;
  const [f] = await systemDb().select({ a: A, p: P }).from(A).innerJoin(P, eq(P.organizationId, A.organizationId)).where(and(eq(A.code, code), inArray(A.status, ["active", "paused"])));
  if (!f || !(await liveOrg(f.a.organizationId))) return null;
  const targets = liveTargets(f.p, await targetChoices(f.a.organizationId));
  const t = path.length ? targets.find((x) => TARGET_PATH[x.kind] === path[0] && x.slug === path[1]) : targets[0];
  if (!t) return null;
  const counts = f.a.status === "active";
  if (count && counts)
    await systemDb()
      .insert(affiliateDays)
      .values({ organizationId: f.a.organizationId, affiliateId: f.a.id, day: new Date().toISOString().slice(0, 10), visits: 1 })
      .onConflictDoUpdate({ target: [affiliateDays.affiliateId, affiliateDays.day], set: { visits: sql`${affiliateDays.visits} + 1` } });
  return { to: `/${TARGET_PATH[t.kind]}/${t.slug}`, remember: counts ? { code: f.a.code, days: f.p.cookieDays } : null };
}

/** Whose private page a link opens. The address stops working when the agency makes a new one. */
async function fromPortal(token: string) {
  const id = longId(String(token).split(".")[0] ?? "");
  if (!id) return null;
  const [a] = await systemDb().select().from(A).where(eq(A.id, id));
  if (!a || readSignedId(portalPurpose(a.keyVersion), token) !== a.id || !["active", "paused"].includes(a.status)) return null;
  const org = await liveOrg(a.organizationId);
  const program = org ? await getProgram(org.id) : null;
  return org && program ? { a, org, program } : null;
}

/** An affiliate's own page. The people they sent are counted, never named: they didn't agree to be tracked by name. */
export async function affiliatePortal(token: string, now = new Date()) {
  const f = await fromPortal(token);
  if (!f) return null;
  const { a, org, program } = f;
  const db = systemDb();
  const [choices, [totals], people, payouts, [v]] = await Promise.all([
    targetChoices(org.id),
    db.select(sums(now)).from(C).where(eq(C.affiliateId, a.id)),
    referralRows(a.id, now),
    db.select().from(O).where(eq(O.affiliateId, a.id)).orderBy(desc(O.paidOn), desc(O.createdAt)).limit(100),
    db.select({ n: sql<number>`coalesce(sum(${affiliateDays.visits}), 0)::int` }).from(affiliateDays).where(eq(affiliateDays.affiliateId, a.id)),
  ]);
  return {
    name: a.name,
    paused: a.status === "paused",
    payTo: a.payTo,
    org: { name: org.name, logoUrl: org.logoUrl, email: org.email, phone: org.phone, timezone: org.timezone },
    deal: termsText(a.terms ?? program.terms),
    holdDays: program.holdDays,
    cookieDays: program.cookieDays,
    rules: program.rules,
    links: linksOf(a.code, liveTargets(program, choices)),
    totals: totals ?? NONE,
    visits: v?.n ?? 0,
    people: people.filter((p) => !p.ended).map((p) => ({ id: p.id, at: p.at, state: p.client?.state ?? null, earned: p.earned })),
    payouts: payouts.map((o) => ({ id: o.id, cents: o.cents, paidOn: o.paidOn, method: o.method })),
  };
}

/** They change where their money goes. The agency hears about it, because a stolen link could do this too. */
export async function savePayTo(token: string, raw: string) {
  const f = await fromPortal(token);
  if (!f) throw notFound("Page");
  const payTo = z.string().trim().min(3, "Say how you'd like to be paid").max(200).parse(raw).replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, " ");
  if (payTo === f.a.payTo) return;
  await systemDb().update(A).set({ payTo, payToChangedAt: new Date() }).where(eq(A.id, f.a.id));
  await notifyMembersWithPermission(f.org.id, "settings.billing", { type: "affiliate.news", title: `${f.a.name} changed how they get paid`, body: `Now: ${payTo}. If that looks odd, call them before you pay.`, link: `/outbound/affiliates/${f.a.id}` });
}

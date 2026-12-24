import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, isNull, lt, ne, or, sql } from "drizzle-orm";
import { courseMembers, invoices, organizations, outboundOrders, outboundProspects, outboundSubscriptions } from "@/server/db/schema";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { formatInTz } from "@/lib/dates";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { firstNameOf } from "@/lib/outbound";
import { orderSum } from "@/lib/shop";
import { readSignedId } from "@/server/security/signed";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { paymentProvider, type SubscriptionState } from "@/server/integrations/payments";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { systemActor, type Actor } from "../_core/actor";
import type { CommandContext } from "../_core/command";
import { notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { notifyMembersWithPermission, notifyUser } from "../notifications";
import { agencyQuery, recordActivity, visitorCtx } from "./gate";
import { NO_RECEIPT, bill, orderUrl, sendOrderEmail, type Order, type Subscription } from "./orders";

/**
 * What people pay for every month or year. Stripe charges the card. Everything here starts by asking Stripe how a
 * subscription stands, and writes down what it says: a message from Stripe, the timer, and a button all do the same
 * thing. So nothing is lost when a message never comes, and nothing in a message is believed.
 */
const S = outboundSubscriptions;
const O = outboundOrders;
type Org = typeof organizations.$inferSelect;
const HOUR = 3600_000;

const paidOff = (s: Pick<Subscription, "payments" | "paidCount">) => s.payments !== null && s.paidCount >= s.payments;
const money = (s: Pick<Subscription, "totalCents" | "currency">) => formatMoney(s.totalCents, s.currency);
const day = (d: Date, org: Pick<Org, "timezone">) => formatInTz(d, org.timezone, "MMMM d, yyyy");

// ---- Keeping up with Stripe ----

/** Stripe says something changed. */
export async function syncByRef(ref: string, account: string | null): Promise<string | null> {
  const [s] = await systemDb().select().from(S).where(eq(S.providerRef, ref));
  // Not known yet: the order it belongs to writes it down, with its first payment.
  if (!s || (s.providerAccount ?? null) !== account) return null;
  await sync(s);
  return s.organizationId;
}

/** Asks Stripe how a subscription stands, and writes down every payment that isn't here yet. */
async function sync(row: Subscription, now = new Date(), /** Somebody here just asked for this, so they don't need an alert about it. */ asked = false): Promise<Subscription> {
  const provider = paymentProvider();
  if (!provider.readSubscription) return row;
  if (row.status === "late") await provider.useNewCard?.(row.providerRef, row.providerAccount).catch((e) => console.error("new card", e));
  const found = await provider.readSubscription(row.providerRef, row.providerAccount);
  // Stripe keeps the ones that ended too. Not finding it means looking in the wrong Stripe account, and nobody loses what they pay for over that.
  if (!found) throw precondition("Stripe doesn't have this subscription. Check that Squall is connected to the same Stripe account it was started on.");
  if (found.orderId !== row.orderId) throw new Error("A subscription doesn't belong to its order");
  const state = found;

  const receipts: { o: Order; token: string }[] = [];
  for (const b of state.paid) {
    const r = b.amountCents > 0 ? await recordBill(row, b) : null;
    if (r) receipts.push(r);
  }
  const { s, org, was, late, who } = await writeDown(row, state, now);
  scheduleEventProcessing();

  if (paidOff(s) && s.status !== "ended" && !s.stopping) {
    // Nobody may be charged for more payments than they agreed to. When this doesn't work it's tried again within the hour.
    await provider.stopSubscription!(s.providerRef, "end", s.providerAccount);
    await systemDb().update(S).set({ stopping: true }).where(eq(S.id, s.id));
    s.stopping = true;
  }
  for (const r of receipts) {
    const unsent = await sendOrderEmail(org, r.o, r.token, s).catch((e) => (console.error("receipt", e), "It didn't go out."));
    if (unsent) await systemDb().update(O).set({ problem: [r.o.problem, NO_RECEIPT].filter(Boolean).join(" ") }).where(eq(O.id, r.o.id));
    if (r.o.problem) await tell(org, s, "Look at a payment", r.o.problem, `/outbound/shop/orders/${r.o.id}`);
  }
  if (late) {
    await write(org, s, who.email, "payment_failed", "Your payment didn't go through", `we couldn't charge ${money(s)} for ${s.line.name} to your card. We'll try again over the next few days. If your card is new, or it ran out, add another one on your order page.`, "Change your card");
    await tell(org, s, `${who.name}'s payment didn't go through`, `${money(s)} for ${s.line.name}. They have an email with a link to change their card, and Stripe tries again by itself.`);
  }
  if (s.status === "ended" && was.status !== "ended" && !paidOff(s)) {
    if (was.status === "late" && !was.stopping) await write(org, s, who.email, "ended", `${s.line.name} has stopped`, `your payments for ${s.line.name} didn't go through, so it has stopped. You won't be charged again. If you'd like to go on, order it again or reply to this email.`, "Open your order");
    if (!asked) await tell(org, s, `${who.name}'s ${s.line.name} has ended`, was.status === "late" ? "Their payments didn't go through." : "There are no more payments.");
  }
  return s;
}

/** One paid bill: an order with a number, an invoice and a line in the books, like any other sale. */
async function recordBill(row: Subscription, b: SubscriptionState["paid"][number]): Promise<{ o: Order; token: string } | null> {
  if ((await systemDb().select({ id: O.id }).from(O).where(eq(O.billRef, b.ref))).length) return null;
  return withSystemTenant({ organizationId: row.organizationId, userId: null }, async (tx) => {
    // One at a time, so the timer and a message from Stripe can't both write it down.
    const [s] = await tx.select().from(S).where(and(eq(S.id, row.id), eq(S.organizationId, row.organizationId))).for("update");
    if (!s || (await tx.select({ id: O.id }).from(O).where(eq(O.billRef, b.ref))).length) return null;
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, s.organizationId));
    const [first] = await tx.select().from(O).where(eq(O.id, s.orderId));
    const had = await tx.select({ id: O.id }).from(O).where(eq(O.subscriptionId, s.id));
    const same = b.amountCents === s.totalCents && b.currency.toLowerCase() === s.currency.toLowerCase();
    // Somebody changed it in Stripe. The money is written down as it is, and a person looks at the tax.
    const line = same ? s.line : { ...s.line, unitCents: b.amountCents, quantity: 1, taxBps: null };
    const problem = [
      same ? null : `Stripe charged ${formatMoney(b.amountCents, b.currency.toUpperCase())} instead of ${money(s)}, so no tax was worked out for it. Check the invoice.`,
      s.payments && had.length >= s.payments ? `They agreed to ${s.payments} payments and this is one more. Refund it.` : null,
    ].filter(Boolean).join(" ") || null;
    const visitor = visitorCtx(tx, org.id);
    const ctx: CommandContext = { tx, actor: systemActor(org), emit: visitor.emit };
    const number = await nextNumber(tx, org.id, "order");
    const [o] = await tx
      .insert(O)
      .values({
        organizationId: org.id, status: "paid", number, lines: [line], currency: s.currency, ...orderSum([line], null, 0), name: first.name, email: first.email, phone: first.phone, company: first.company,
        prospectId: s.prospectId, providerAccount: s.providerAccount, expiresAt: b.at, paidAt: b.at, subscriptionId: s.id, renewal: true, billRef: b.ref, problem,
      })
      .returning();
    const inv = await bill(ctx, o, number, { at: b.at, paymentRef: b.paymentRef ?? b.ref, checkoutRef: null });
    const [done] = await tx.update(O).set({ invoiceId: inv.id }).where(eq(O.id, o.id)).returning();
    if (s.prospectId) await recordActivity(tx, visitor.actor, s.prospectId, { kind: "order", title: `Paid for ${s.line.name} again`.slice(0, 200), detail: `${formatMoney(o.totalCents, o.currency)}, order ${number}`, link: `/outbound/shop/orders/${o.id}` });
    return { o: done, token: inv.token };
  });
}

async function writeDown(row: Subscription, state: SubscriptionState, now: Date) {
  return withSystemTenant({ organizationId: row.organizationId, userId: null }, async (tx) => {
    const [was] = await tx.select().from(S).where(and(eq(S.id, row.id), eq(S.organizationId, row.organizationId))).for("update");
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, was.organizationId));
    const [who] = await tx.select({ name: O.name, email: O.email }).from(O).where(eq(O.id, was.orderId));
    const late = state.status === "late" && !!state.openRef && was.toldBillRef !== state.openRef;
    const [s] = await tx
      .update(S)
      .set({
        status: state.status, stopping: state.stopping, paidCount: Math.max(was.paidCount, state.paid.length), endedAt: state.status === "ended" ? was.endedAt ?? state.endedAt ?? now : null, checkedAt: now,
        // While a payment is late, Stripe already counts the time nobody paid for yet.
        paidUntil: state.status === "active" ? state.periodEnd : was.paidUntil, providerCustomerRef: state.customerRef ?? was.providerCustomerRef,
        ...(late ? { toldBillRef: state.openRef } : {}),
      })
      .where(eq(S.id, was.id))
      .returning();
    const over = s.status === "ended" && was.status !== "ended" && !paidOff(s);
    if (over) await endPlaces(tx, s, now);
    if ((late || over) && s.prospectId) {
      const ctx = visitorCtx(tx, org.id);
      await recordActivity(tx, ctx.actor, s.prospectId, { kind: "order", title: (late ? `A payment for ${s.line.name} didn't go through` : `${s.line.name} ended`).slice(0, 200), detail: money(s), link: `/outbound/shop/orders/${s.orderId}` });
      await ctx.emit({ type: late ? "outbound.payment_late" : "outbound.subscription_ended", entityType: "outbound_prospect", entityId: s.prospectId, payload: { prospectId: s.prospectId, subscriptionId: s.id, productIds: [s.line.productId] } });
    }
    return { s, org, was, late, who };
  });
}

/** Closes the courses this was paying for, unless something else they bought still covers them. What they did is kept. */
async function endPlaces(tx: Tx, s: Subscription, now: Date) {
  const [first] = await tx.select({ places: O.places }).from(O).where(eq(O.id, s.orderId));
  for (const { memberId } of first?.places ?? []) {
    const [other] = await tx
      .select({ id: O.id })
      .from(O)
      .leftJoin(S, eq(S.id, O.subscriptionId))
      .leftJoin(invoices, eq(invoices.id, O.invoiceId))
      .where(and(eq(O.organizationId, s.organizationId), eq(O.status, "paid"), ne(O.id, s.orderId), sql`${O.places} @> ${JSON.stringify([{ memberId }])}::jsonb`, or(isNull(S.id), ne(S.status, "ended"), sql`${S.paidCount} >= ${S.payments}`), or(isNull(invoices.id), sql`${invoices.amountRefundedCents} < ${O.totalCents}`)))
      .limit(1);
    // A place the agency gave, or they had before, was never part of what they paid for.
    if (!other) await tx.update(courseMembers).set({ endedAt: now }).where(and(eq(courseMembers.id, memberId), eq(courseMembers.organizationId, s.organizationId), eq(courseMembers.source, "order"), isNull(courseMembers.endedAt)));
  }
}

const tellLink = (s: Subscription) => `/outbound/shop/orders/${s.orderId}`;
async function tell(org: Org, s: Subscription, title: string, body: string, link = tellLink(s)) {
  const [p] = s.prospectId ? await systemDb().select({ owner: outboundProspects.ownerId }).from(outboundProspects).where(eq(outboundProspects.id, s.prospectId)) : [];
  const n = { type: "outbound.order", title: title.slice(0, 200), body, link };
  await (p?.owner ? notifyUser(org.id, p.owner, n) : notifyMembersWithPermission(org.id, "leads.edit", n)).catch((e) => console.error("subscription alert", e));
}

/** A note to the buyer about their own payments. Never an offer. */
async function write(org: Org, s: Subscription, to: string, kind: string, subject: string, words: string, button: string) {
  const [o] = await systemDb().select({ name: O.name }).from(O).where(eq(O.id, s.orderId));
  const first = firstNameOf(o.name);
  const text = `${/[:/@<>{}]|\w\.\w{2}/.test(first) ? "Hi there" : `Hi ${first}`}, ${words}`;
  const url = orderUrl(s.orderId);
  await sendEmail({
    organizationId: org.id, to, subject: subject.slice(0, 200), category: `order.${kind}`, entityType: "outbound_subscription", entityId: s.id, replyTo: org.email ?? undefined,
    html: emailLayout({ businessName: org.name, heading: subject, bodyHtml: `<p>${escapeHtml(text)}</p>`, action: { label: button, url }, footer: "Anyone with the link can open your order." }),
    text: `${text}\n\n${button}: ${url}`,
  }).catch((e) => console.error("subscription email", e));
}

/** The timer: asks Stripe about each one once a day, and more often around the day a payment is due. */
export async function syncDue(now = new Date()): Promise<number> {
  const ago = (h: number) => new Date(now.getTime() - h * HOUR);
  const due = await systemDb()
    .select()
    .from(S)
    .where(and(ne(S.status, "ended"), or(lt(S.checkedAt, ago(24)), and(lt(S.checkedAt, ago(6)), eq(S.status, "late")), and(lt(S.checkedAt, ago(1)), or(lt(S.paidUntil, now), and(eq(S.stopping, false), sql`${S.paidCount} >= ${S.payments}`))))))
    .orderBy(asc(S.checkedAt))
    .limit(10);
  let n = 0;
  for (const s of due) {
    // Whoever changes the time first has it, so two timers don't both ask.
    const [mine] = await systemDb().update(S).set({ checkedAt: now }).where(and(eq(S.id, s.id), eq(S.checkedAt, s.checkedAt))).returning();
    if (!mine) continue;
    await sync(mine, now).then(() => n++, (e) => console.error("checking a subscription", e));
  }
  await remindYearly(now);
  return n;
}

/** A yearly payment is easy to forget. Some provinces ask for a note 30 to 60 days before it, so everybody gets one. */
const REMIND = 45 * 24 * HOUR;
async function remindYearly(now: Date) {
  const rows = await systemDb()
    .update(S)
    .set({ remindedFor: sql`${S.paidUntil}` })
    .where(and(eq(S.every, "year"), eq(S.status, "active"), eq(S.stopping, false), or(isNull(S.payments), sql`${S.paidCount} < ${S.payments}`), sql`${S.paidUntil} > ${now.toISOString()}::timestamptz`, lt(S.paidUntil, new Date(now.getTime() + REMIND)), sql`${S.remindedFor} is distinct from ${S.paidUntil}`))
    .returning();
  for (const s of rows) {
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, s.organizationId));
    const [o] = await systemDb().select({ email: O.email }).from(O).where(eq(O.id, s.orderId));
    const on = day(s.paidUntil!, org);
    await write(org, s, o.email, "renews", `${s.line.name} renews on ${on}`, `${s.line.name} goes on for another year on ${on}, and ${money(s)} is charged to your card then. You don't have to do anything to keep it. ${s.payments ? "" : "If you don't want it any more, stop it on your order page before that day and you won't be charged."}`.trim(), s.payments ? "See your plan" : "See or stop it");
  }
}

// ---- The buyer ----

async function planBehind(token: string) {
  const id = readSignedId("order", token);
  const [r] = id ? await systemDb().select({ s: S, org: organizations, name: O.name, email: O.email }).from(S).innerJoin(O, eq(O.id, S.orderId)).innerJoin(organizations, eq(organizations.id, S.organizationId)).where(eq(S.orderId, id)) : [];
  if (!r) throw notFound("Order");
  if (r.s.status === "ended") throw precondition("This has already ended, so there's nothing to change.");
  return r;
}

/** Stops it, or takes that back, from the buyer's own order page. */
export async function buyerStop(token: string, stop: boolean): Promise<void> {
  const { s, org, name, email } = await planBehind(token);
  if (s.payments !== null) throw precondition(`This is one price in ${s.payments} payments, so it can't be stopped here. Write to ${org.name} about it.`);
  // Pressed twice, or from an old page: it's already how they want it, and they aren't written to again.
  if (s.stopping === stop && s.status === "active") return;
  await change(s, stop ? "end" : "keep");
  await tellStopped(org, s.id, email, stop, `${name} ${stop ? "stopped" : "kept"} ${s.line.name}`);
}

/** Stripe's own page for another card. Squall never sees the number. */
export async function buyerCardPage(token: string): Promise<{ url: string }> {
  const { s } = await planBehind(token);
  const provider = paymentProvider();
  if (!s.providerCustomerRef || !provider.changeCardPage) throw precondition("The card can't be changed here right now. Please get in touch instead.");
  const back = orderUrl(s.orderId);
  return { url: await provider.changeCardPage(s.providerCustomerRef, { back, done: `${back}/card` }, s.providerAccount) };
}

/** They're back from changing their card: use it, and pay what was still open. */
export async function buyerCardChanged(token: string): Promise<void> {
  const { s } = await planBehind(token);
  await paymentProvider().useNewCard?.(s.providerRef, s.providerAccount);
  await sync(s);
}

/** Tells Stripe, then reads back what it made of it. */
async function change(s: Subscription, how: "end" | "now" | "keep"): Promise<Subscription> {
  const provider = paymentProvider();
  if (!provider.stopSubscription) throw precondition("Stripe can't be reached right now. Nothing was changed.");
  // Nothing is paid for while a payment is late, so there's no time left to run out.
  const mark = (stopping: boolean) => systemDb().update(S).set({ stopping }).where(eq(S.id, s.id));
  // Marked first: Stripe's own message can be here before its answer, and this way that isn't taken for a payment that failed.
  if (how !== "keep") await mark(true);
  try {
    await provider.stopSubscription(s.providerRef, how === "end" && s.status === "late" ? "now" : how, s.providerAccount);
  } catch (e) {
    await mark(s.stopping);
    throw e;
  }
  return sync(s, new Date(), true);
}

async function tellStopped(org: Org, id: string, email: string, stop: boolean, title: string | null) {
  const [s] = await systemDb().select().from(S).where(eq(S.id, id));
  const until = s.status !== "ended" && s.paidUntil ? day(s.paidUntil, org) : null;
  if (stop) await write(org, s, email, "stopped", `You've stopped ${s.line.name}`, until ? `${s.line.name} is stopped. You've paid until ${until}, so you have it until then. You won't be charged again.` : `${s.line.name} is stopped. You won't be charged again.`, "Open your order");
  if (title) await tell(org, s, title, stop ? (until ? `It runs until ${until}, and there are no more payments.` : "There are no more payments.") : `The next payment is on ${until}.`);
}

// ---- The agency's side ----

export const listSubscriptions = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const mine = eq(S.organizationId, actor.organizationId);
    const rows = await tx
      .select({ id: S.id, orderId: S.orderId, name: O.name, line: S.line, every: S.every, payments: S.payments, paidCount: S.paidCount, totalCents: S.totalCents, currency: S.currency, status: S.status, stopping: S.stopping, paidUntil: S.paidUntil, endedAt: S.endedAt })
      .from(S)
      .innerJoin(O, eq(O.id, S.orderId))
      .where(mine)
      .orderBy(sql`case ${S.status} when 'late' then 0 when 'active' then 1 else 2 end`, asc(S.paidUntil), desc(S.createdAt))
      .limit(300);
    const [t] = await tx
      .select({
        monthlyCents: sql<number>`coalesce(sum(case ${S.every} when 'year' then ${S.itemsCents} / 12.0 else ${S.itemsCents} end) filter (where ${S.status} <> 'ended' and not ${S.stopping}), 0)::bigint`.mapWith(Number),
        running: sql<number>`count(*) filter (where ${S.status} <> 'ended' and not ${S.stopping})::int`,
        late: sql<number>`count(*) filter (where ${S.status} = 'late')::int`,
      })
      .from(S)
      .where(mine);
    return { rows: rows.map((r) => ({ ...r, paidOff: paidOff(r) })), stats: t };
  });

/** The team stops it for them, or lets it go on after all. Money already paid is only given back by hand. */
export async function stopSubscription(actor: Actor, raw: { id: string; how: "end" | "now" | "keep" }) {
  const { id, how } = z.object({ id: z.uuid(), how: z.enum(["end", "now", "keep"]) }).parse(raw);
  const f = await agencyQuery(actor, "leads.edit", async (tx) => {
    const [r] = await tx.select({ s: S, org: organizations, email: O.email }).from(S).innerJoin(O, eq(O.id, S.orderId)).innerJoin(organizations, eq(organizations.id, S.organizationId)).where(and(eq(S.id, id), eq(S.organizationId, actor.organizationId)));
    if (!r) throw notFound("Subscription");
    if (r.s.status === "ended") throw precondition("This has already ended.");
    if (paidOff(r.s)) throw precondition("Everything is paid, so it ends by itself.");
    if (how !== "keep" && r.s.prospectId) await recordActivity(tx, actor, r.s.prospectId, { kind: "order", title: `Stopped ${r.s.line.name}`.slice(0, 200), detail: how === "now" ? "Right away" : "When the time they've paid for runs out", link: tellLink(r.s) });
    return r;
  });
  const s = await change(f.s, how);
  if (how !== "keep") await tellStopped(f.org, s.id, f.email, true, null);
  return { status: s.status, stopping: s.stopping };
}

/** Asks Stripe right now, for when something was changed there. */
export async function checkSubscription(actor: Actor, id: string) {
  const s = await agencyQuery(actor, "leads.edit", async (tx) => (await tx.select().from(S).where(and(eq(S.id, z.uuid().parse(id)), eq(S.organizationId, actor.organizationId))))[0]);
  if (!s) throw notFound("Subscription");
  await sync(s);
}

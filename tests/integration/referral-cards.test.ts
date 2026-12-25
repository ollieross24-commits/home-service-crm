import { processEvents } from "@/server/events/processor";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, invoices, payments, referralCards } from "@/server/db/schema";
import { normalizePhone } from "@/lib/phone";
import { createCustomer } from "@/server/domain/customers";
import { createJob, transitionJobStatus } from "@/server/domain/jobs";
import { createInvoiceFromJob, getInvoice, issueInvoice } from "@/server/domain/invoices";
import { recordPayment, refundPayment } from "@/server/domain/payments";
import { trialBalance } from "@/server/domain/accounting";
import { issueReferralCards, issueReferralCardsToPaidCustomers, previewReferralCode, redeemReferralCard, setReferralCardSettings, undoReferralCardUse, voidReferralCard, cardsForPortal, customerReferralCards } from "@/server/domain/referrals/cards";
import "@/server/domain/referrals/consumer";
import { listConsumers } from "@/server/events/registry";
import { referralCardsPdf } from "@/server/domain/referrals/cards-pdf";
import { cardCounts } from "@/lib/referral-cards";
import { referralCardTerms } from "@/lib/referral-card-terms";
import { getCardByToken } from "@/server/domain/referrals/cards";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { businessSlot, createOrgWithOwner } from "../support/factories";

let sent: string[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (sent.push(`${i.to}|${i.body}`), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
beforeEach(() => {
  sent = [];
  setSmsProviderForTests(fake);
});
afterEach(() => setSmsProviderForTests(null));

let n = 0;
type Org = Awaited<ReturnType<typeof createOrgWithOwner>>;

async function shop() {
  const o = await createOrgWithOwner("Ross' Washes");
  const r = await setReferralCardSettings(o.actor, { enabled: true, amount: 50, perHouse: 3, neededBeforeOwn: 2, autoIssue: true });
  if (!r.ok) throw new Error(r.error.message);
  return o;
}

/** A customer with one sent invoice. */
async function person(o: Org, over: { email?: string; phone?: string; line1?: string; postalCode?: string; price?: number } = {}) {
  n++;
  const c = await createCustomer(o.actor, {
    firstName: `Person${n}`,
    lastName: "Test",
    email: over.email ?? `person${n}-${Math.random().toString(36).slice(2, 7)}@example.com`,
    phone: over.phone ?? `902555${String(1000 + n).slice(-4)}`,
    address: { line1: over.line1 ?? `${100 + n} Elm St`, postalCode: over.postalCode ?? `C1N ${n}A${n}` },
  });
  if (!c.ok) throw new Error(c.error.message);
  const j = await createJob(o.actor, { customerId: c.data.id, items: [{ name: "Windows", quantity: 1, unitPriceCents: over.price ?? 20000, taxRateBps: 0 }], startsAt: businessSlot().toISOString() });
  if (!j.ok) throw new Error(j.error.message);
  await transitionJobStatus(o.actor, { id: j.data.id, to: "started" });
  await transitionJobStatus(o.actor, { id: j.data.id, to: "completed" });
  const inv = await createInvoiceFromJob(o.actor, { jobId: j.data.id });
  if (!inv.ok) throw new Error(inv.error.message);
  await issueInvoice(o.actor, { id: inv.data.id });
  return { customerId: c.data.id, invoiceId: inv.data.id };
}

async function houseWithCards(o: Org, over: Parameters<typeof person>[1] = {}) {
  const h = await person(o, over);
  const r = await issueReferralCards(o.actor, { customerId: h.customerId });
  if (!r.ok) throw new Error(r.error.message);
  const cards = await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, h.customerId));
  return { ...h, cards: cards.sort((a, b) => a.slot - b.slot) };
}

const use = (o: Org, code: string, invoiceId: string) => redeemReferralCard(o.actor, { code, invoiceId });

/** The customer pays whatever is left on the bill, in full. */
async function payInFull(o: Org, invoiceId: string) {
  const bal = (await getInvoice(o.actor, invoiceId)).balanceCents;
  const r = await recordPayment(o.actor, { invoiceId, amount: (bal / 100).toFixed(2) as unknown as number, method: "cash" });
  if (!r.ok) throw new Error(r.error.message);
  return r.data.id;
}

describe("referral cards", () => {
  it("gives a house its set once, each card with its own ID, and only when switched on", async () => {
    const o = await createOrgWithOwner("Off Washes");
    const c = await person(o);
    const off = await issueReferralCards(o.actor, { customerId: c.customerId });
    expect(off.ok).toBe(false);
    await setReferralCardSettings(o.actor, { enabled: true, amount: 50, perHouse: 3, neededBeforeOwn: 2, autoIssue: true });
    const a = await issueReferralCards(o.actor, { customerId: c.customerId });
    const b = await issueReferralCards(o.actor, { customerId: c.customerId });
    expect(a.ok && a.data.made).toBe(3);
    expect(b.ok && b.data.made).toBe(0);
    const cards = await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, c.customerId));
    expect(cards).toHaveLength(3);
    expect(new Set(cards.map((x) => x.code)).size).toBe(3);
    expect(new Set(cards.map((x) => x.token)).size).toBe(3);
    expect(cards.every((x) => x.amountCents === 5000 && x.status === "active")).toBe(true);
    const view = await customerReferralCards(o.actor, c.customerId);
    expect(view.progress).toMatchObject({ used: 0, needed: 2, unlocked: false });
  });

  it("the house can use its own only after two different new customers used theirs", async () => {
    const o = await shop();
    const house = await houseWithCards(o);
    const [c1, c2, c3] = house.cards;
    const n1 = await person(o);
    const n2 = await person(o);

    const early = await use(o, c3.code, house.invoiceId);
    expect(early.ok).toBe(false);
    expect(early.ok ? "" : early.error.message).toMatch(/2 more/);

    const r1 = await use(o, c1.code.toLowerCase(), n1.invoiceId);
    expect(r1.ok && r1.data).toMatchObject({ as: "new", amountCents: 5000 });
    expect((await getInvoice(o.actor, n1.invoiceId)).balanceCents).toBe(15000);
    // used, but the bill isn't paid yet, so it doesn't count
    const waiting = await use(o, c3.code, house.invoiceId);
    expect(waiting.ok).toBe(false);
    expect(waiting.ok ? "" : waiting.error.message).toMatch(/2 more/);
    expect((await customerReferralCards(o.actor, house.customerId)).progress).toMatchObject({ used: 0, pending: 1, left: 2, unlocked: false });
    await payInFull(o, n1.invoiceId);
    const one = await use(o, c3.code, house.invoiceId);
    expect(one.ok).toBe(false);
    expect(one.ok ? "" : one.error.message).toMatch(/One more/);
    expect((await customerReferralCards(o.actor, house.customerId)).progress).toMatchObject({ used: 1, left: 1, unlocked: false });

    expect((await use(o, c2.code, n2.invoiceId)).ok).toBe(true);
    expect((await customerReferralCards(o.actor, house.customerId)).progress).toMatchObject({ used: 1, pending: 1, unlocked: false });
    await payInFull(o, n2.invoiceId);
    expect((await customerReferralCards(o.actor, house.customerId)).progress).toMatchObject({ used: 2, left: 0, pending: 0, unlocked: true });
    const own = await use(o, c3.code, house.invoiceId);
    expect(own.ok && own.data).toMatchObject({ as: "owner", amountCents: 5000 });
    expect((await getInvoice(o.actor, house.invoiceId)).balanceCents).toBe(15000);

    // all three are spent; the house can't take a second
    const rows = await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, house.customerId));
    expect(rows.every((r) => r.status === "used")).toBe(true);
    expect((await customerReferralCards(o.actor, house.customerId)).progress.ownUsed).toBe(true);

    // a discount, not money in: the books balance and nothing was texted
    expect((await trialBalance(o.actor)).balanced).toBe(true);
    expect(sent).toHaveLength(0);
  });

  it("one new customer can't use two cards, and a card can't be used twice", async () => {
    const o = await shop();
    const house = await houseWithCards(o);
    const [c1, c2] = house.cards;
    const n1 = await person(o);
    const first = await use(o, c1.code, n1.invoiceId);
    expect(first.ok).toBe(true);
    // same card again, same bill, other bill
    const again = await use(o, c1.code, n1.invoiceId);
    expect(again.ok).toBe(false);
    // a second card by the same customer on another bill of theirs
    const j = await createJob(o.actor, { customerId: n1.customerId, items: [{ name: "Gutters", quantity: 1, unitPriceCents: 10000, taxRateBps: 0 }], startsAt: businessSlot(4).toISOString() });
    if (!j.ok) throw new Error();
    await transitionJobStatus(o.actor, { id: j.data.id, to: "started" });
    await transitionJobStatus(o.actor, { id: j.data.id, to: "completed" });
    const inv2 = await createInvoiceFromJob(o.actor, { jobId: j.data.id });
    if (!inv2.ok) throw new Error();
    await issueInvoice(o.actor, { id: inv2.data.id });
    const second = await use(o, c2.code, inv2.data.id);
    expect(second.ok).toBe(false);
    expect(second.ok ? "" : second.error.message).toMatch(/already used a referral card/);
    const [row] = await systemDb().select().from(referralCards).where(eq(referralCards.id, c2.id));
    expect(row.status).toBe("active");
  });

  it("refuses the same address, phone or email as the house, and customers who have paid before", async () => {
    const o = await shop();
    const house = await houseWithCards(o, { email: "owner@example.com", phone: "9025559000", line1: "7 Birch Rd", postalCode: "C1A 1A1" });
    const [c1] = house.cards;
    // The duplicate check at sign-up would stop these being created, so make them match afterwards, as a typo or a later edit could.
    const sameEmail = await person(o);
    await systemDb().update(customers).set({ email: "OWNER@example.com" }).where(eq(customers.id, sameEmail.customerId));
    const samePhone = await person(o);
    await systemDb().update(customers).set({ phone: "(902) 555-9000", phoneNormalized: normalizePhone("(902) 555-9000") }).where(eq(customers.id, samePhone.customerId));
    const sameAddr = await person(o, { line1: "7 birch rd.", postalCode: "c1a1a1" });
    for (const p of [sameEmail, samePhone, sameAddr]) {
      const r = await use(o, c1.code, p.invoiceId);
      expect(r.ok).toBe(false);
    }
    const old = await person(o);
    await systemDb().update(invoices).set({ amountPaidCents: 100 }).where(eq(invoices.customerId, old.customerId));
    // the old customer has another, unpaid bill; the paid one makes them not new
    const fresh = await person(o);
    await systemDb().update(invoices).set({ customerId: old.customerId }).where(eq(invoices.id, fresh.invoiceId));
    const prior = await use(o, c1.code, fresh.invoiceId);
    expect(prior.ok).toBe(false);
    expect(prior.ok ? "" : prior.error.message).toMatch(/paid a bill before/);
    const p = await previewReferralCode(o.actor, { code: c1.code, invoiceId: sameAddr.invoiceId });
    expect(p).toMatchObject({ found: true, as: null });
    const [row] = await systemDb().select().from(referralCards).where(eq(referralCards.id, c1.id));
    expect(row.status).toBe("active");
  });

  it("a card from another business is never found", async () => {
    const a = await shop();
    const b = await shop();
    const house = await houseWithCards(a);
    const theirs = await person(b);
    const r = await use(b, house.cards[0].code, theirs.invoiceId);
    expect(r.ok).toBe(false);
    expect(await previewReferralCode(b.actor, { code: house.cards[0].code, invoiceId: theirs.invoiceId })).toMatchObject({ found: false });
  });

  it("can't be refunded as money, can be undone, and a cancelled card is refused", async () => {
    const o = await shop();
    const house = await houseWithCards(o);
    const [c1, c2, c3] = house.cards;
    const n1 = await person(o);
    const n2 = await person(o);
    expect((await use(o, c1.code, n1.invoiceId)).ok).toBe(true);
    const [pay] = await systemDb().select().from(payments).where(and(eq(payments.invoiceId, n1.invoiceId)));
    const refund = await refundPayment(o.actor, { paymentId: pay.id, amount: "50", reason: "oops" });
    expect(refund.ok).toBe(false);

    expect((await use(o, c2.code, n2.invoiceId)).ok).toBe(true);
    await payInFull(o, n1.invoiceId);
    await payInFull(o, n2.invoiceId);
    expect((await use(o, c3.code, house.invoiceId)).ok).toBe(true);
    // the house's own use rests on the two new customers
    const blocked = await undoReferralCardUse(o.actor, { id: c1.id });
    expect(blocked.ok).toBe(false);
    expect((await undoReferralCardUse(o.actor, { id: c3.id })).ok).toBe(true);
    expect((await getInvoice(o.actor, house.invoiceId)).balanceCents).toBe(20000);
    expect((await undoReferralCardUse(o.actor, { id: c1.id })).ok).toBe(true);
    expect((await getInvoice(o.actor, n1.invoiceId)).balanceCents).toBe(5000);
    const [back] = await systemDb().select().from(referralCards).where(eq(referralCards.id, c1.id));
    expect(back).toMatchObject({ status: "active", usedByCustomerId: null, usedInvoiceId: null });
    expect((await trialBalance(o.actor)).balanced).toBe(true);

    expect((await voidReferralCard(o.actor, { id: c1.id, reason: "lost" })).ok).toBe(true);
    const gone = await use(o, c1.code, n1.invoiceId);
    expect(gone.ok).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("the portal shows a house its own cards without naming anyone else", async () => {
    const o = await shop();
    const house = await houseWithCards(o);
    const n1 = await person(o);
    await use(o, house.cards[0].code, n1.invoiceId);
    await payInFull(o, n1.invoiceId);
    const view = await cardsForPortal(house.customerId);
    expect(view?.cards).toHaveLength(3);
    expect(view?.progress).toMatchObject({ used: 1, left: 1 });
    expect(JSON.stringify(view)).not.toMatch(/Person\d/);
    expect(await cardsForPortal(n1.customerId)).toBeNull();
  });

  it("bulk-issue gives paid customers a set and leaves the rest", async () => {
    const o = await shop();
    const paid = await person(o);
    const unpaid = await person(o);
    await systemDb().update(invoices).set({ status: "paid", amountPaidCents: 20000 }).where(eq(invoices.id, paid.invoiceId));
    const r = await issueReferralCardsToPaidCustomers(o.actor, {});
    expect(r.ok && r.data.houses).toBe(1);
    expect(await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, paid.customerId))).toHaveLength(3);
    expect(await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, unpaid.customerId))).toHaveLength(0);
  });

  it("refuses settings where the house can't keep a card of its own", async () => {
    const o = await createOrgWithOwner("Bad Washes");
    const r = await setReferralCardSettings(o.actor, { enabled: true, amount: 50, perHouse: 3, neededBeforeOwn: 3, autoIssue: true });
    expect(r.ok).toBe(false);
  });

  it("makes a printable sheet and a private link for each card", async () => {
    const o = await shop();
    const house = await houseWithCards(o);
    const pdf = await referralCardsPdf({ businessName: "Ross' Washes", color: "#0f766e", qrUrl: "https://example.com/refer/ABC", cards: house.cards.map((c) => ({ code: c.code, amountCents: c.amountCents, currency: c.currency, slot: c.slot, of: 3 })) });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    const g = await getCardByToken(house.cards[0].token);
    expect(g?.card.code).toBe(house.cards[0].code);
    expect(await getCardByToken("nope")).toBeNull();
  });

  it("hands out a set when a first bill is paid in full, never for old events, and never messages anyone", async () => {
    const o = await shop();
    const consumer = listConsumers().find((c) => c.name === "referral_cards.auto_issue")!;
    const a = await person(o);
    await systemDb().update(invoices).set({ status: "paid", amountPaidCents: 20000 }).where(eq(invoices.id, a.invoiceId));
    const ev = (invoiceId: string, customerId: string, ageDays = 0) => ({ id: crypto.randomUUID(), organizationId: o.actor.organizationId, type: "payment.received", entityType: "payment", entityId: crypto.randomUUID(), payload: { invoiceId, customerId }, actorUserId: null, occurredAt: new Date(Date.now() - ageDays * 86400_000) });
    expect(await consumer.handle(ev(a.invoiceId, a.customerId, 10))).toBe("skipped");
    expect(await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, a.customerId))).toHaveLength(0);
    await consumer.handle(ev(a.invoiceId, a.customerId));
    expect(await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, a.customerId))).toHaveLength(3);
    // an unpaid bill does nothing
    const b = await person(o);
    expect(await consumer.handle(ev(b.invoiceId, b.customerId))).toBe("skipped");
    expect(sent).toHaveLength(0);
  });

  it("hands them out by itself when a real payment comes in", async () => {
    const o = await shop();
    const a = await person(o);
    await payInFull(o, a.invoiceId);
    await processEvents({ limit: 20_000 });
    expect(await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, a.customerId))).toHaveLength(3);
    expect(sent).toHaveLength(0);
  });

  it("a card only counts once the new customer's bill is paid in full, and stops counting if it's refunded", async () => {
    const o = await shop();
    const house = await houseWithCards(o);
    const n1 = await person(o);
    expect((await use(o, house.cards[0].code, n1.invoiceId)).ok).toBe(true);
    const progress = async () => (await customerReferralCards(o.actor, house.customerId)).progress;
    expect(await progress()).toMatchObject({ used: 0, pending: 1 });
    // part-paid still doesn't count
    const part = await recordPayment(o.actor, { invoiceId: n1.invoiceId, amount: "100" as unknown as number, method: "cash" });
    expect(part.ok).toBe(true);
    expect(await progress()).toMatchObject({ used: 0, pending: 1 });
    const payId = await payInFull(o, n1.invoiceId);
    expect(await progress()).toMatchObject({ used: 1, pending: 0 });
    // a refund that leaves the bill short takes it back off the count
    const refund = await refundPayment(o.actor, { paymentId: payId, amount: "10", reason: "goodwill" });
    expect(refund.ok).toBe(true);
    expect(await progress()).toMatchObject({ used: 0, pending: 1 });
    // the rows say which card is waiting
    const view = await customerReferralCards(o.actor, house.customerId);
    expect(view.rows.find((r) => r.status === "used")?.counted).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("a bill covered only by the card isn't a paid bill, and earns no cards of its own", async () => {
    const o = await shop();
    const house = await houseWithCards(o);
    const small = await person(o, { price: 4000 });
    const used = await use(o, house.cards[0].code, small.invoiceId);
    expect(used.ok && used.data.amountCents).toBe(4000);
    expect((await getInvoice(o.actor, small.invoiceId)).invoice.status).toBe("paid");
    expect((await customerReferralCards(o.actor, house.customerId)).progress).toMatchObject({ used: 0, pending: 1 });
    expect(cardCounts({ status: "paid", totalCents: 4000, amountPaidCents: 4000, amountRefundedCents: 0 }, 4000)).toBe(false);
    expect(cardCounts({ status: "paid", totalCents: 20000, amountPaidCents: 20000, amountRefundedCents: 0 }, 5000)).toBe(true);
    expect(cardCounts({ status: "partially_paid", totalCents: 20000, amountPaidCents: 15000, amountRefundedCents: 0 }, 5000)).toBe(false);
    const consumer = listConsumers().find((c) => c.name === "referral_cards.auto_issue")!;
    const ev = { id: crypto.randomUUID(), organizationId: o.actor.organizationId, type: "payment.received", entityType: "payment", entityId: crypto.randomUUID(), payload: { invoiceId: small.invoiceId, customerId: small.customerId, method: "referral_card" }, actorUserId: null, occurredAt: new Date() };
    expect(await consumer.handle(ev)).toBe("skipped");
    expect(await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, small.customerId))).toHaveLength(0);
    // even without the method flag, a card-only bill doesn't earn cards
    expect(await consumer.handle({ ...ev, payload: { invoiceId: small.invoiceId, customerId: small.customerId } })).toBe("skipped");
    expect(await systemDb().select().from(referralCards).where(eq(referralCards.ownerCustomerId, small.customerId))).toHaveLength(0);
  });

  it("writes terms and a data policy from the settings, with the business's own extra lines", async () => {
    const o = await shop();
    const saved = await setReferralCardSettings(o.actor, { enabled: true, amount: 50, perHouse: 3, neededBeforeOwn: 2, autoIssue: true, extraTerms: "Cards expire 12 months after they are made." });
    expect(saved.ok).toBe(true);
    const house = await houseWithCards(o);
    const g = await getCardByToken(house.cards[0].token);
    expect(g?.cfg.extraTerms).toMatch(/expire/);
    const t = referralCardTerms({ business: "Ross' Washes", amount: "$50", perHouse: 3, neededBeforeOwn: 2, extraTerms: g!.cfg.extraTerms, contact: { email: "hi@ross.test", phone: null, website: null } });
    const text = JSON.stringify([t.terms, t.privacy]);
    expect(text).toMatch(/\$50 off one bill/);
    expect(text).toMatch(/paid in full/);
    expect(text).toMatch(/Cards expire 12 months/);
    expect(text).toMatch(/hi@ross\.test/);
    expect(text).not.toMatch(/undefined|null/);
    // the printed card carries a short line and the link to the full terms
    const pdf = await referralCardsPdf({ businessName: "Ross' Washes", color: "#0f766e", qrUrl: "https://example.com/refer/ABC", cards: [{ code: house.cards[0].code, amountCents: 5000, currency: "CAD", slot: 1, of: 3, termsUrl: "https://example.com/rc/abc/terms" }] });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    const bad = await setReferralCardSettings(o.actor, { enabled: true, amount: 50, perHouse: 3, neededBeforeOwn: 2, autoIssue: true, extraTerms: "x".repeat(1001) });
    expect(bad.ok).toBe(false);
  });
});

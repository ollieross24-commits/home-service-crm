import { afterEach, describe, expect, it } from "vitest";
import Stripe from "stripe";
import { eq, sql } from "drizzle-orm";
import { systemDb, withTenant } from "@/server/db/client";
import { journalLines, organizations, payments, webhookEvents } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob, getJob, transitionJobStatus } from "@/server/domain/jobs";
import { createInvoiceFromJob, getInvoice, issueInvoice, voidInvoice, getPublicInvoice } from "@/server/domain/invoices";
import { handleProviderEvent, recordPayment, refundPayment, startCardCheckout } from "@/server/domain/payments";
import { createExpense, deleteExpense, listExpenseCategories, updateExpense } from "@/server/domain/expenses";
import { balanceSheet, cashFlow, hstReport, profitAndLoss, receivablesAging, trialBalance } from "@/server/domain/accounting";
import { setPaymentProviderForTests, type PaymentProvider } from "@/server/integrations/payments";
import { stripeProvider } from "@/server/integrations/payments/stripe";
import { businessSlot, createOrgWithOwner, expectDbError } from "../support/factories";

const today = new Date().toISOString().slice(0, 10);
const tomorrow = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
const yearAgo = "2000-01-01";

async function completedJob(priceCents = 20000) {
  const o = await createOrgWithOwner();
  // the platform owner's own business takes card payments on the platform Stripe account
  await systemDb().update(organizations).set({ billingStatus: "exempt" }).where(eq(organizations.id, o.actor.organizationId));
  const c = await createCustomer(o.actor, { firstName: "Pay", lastName: "Er", email: "payer@example.com", address: { line1: "1 Main" } });
  if (!c.ok) throw new Error();
  const j = await createJob(o.actor, { customerId: c.data.id, items: [{ name: "Windows", quantity: 1, unitPriceCents: priceCents, taxRateBps: 1500 }], startsAt: businessSlot().toISOString() });
  if (!j.ok) throw new Error(j.error.message);
  await transitionJobStatus(o.actor, { id: j.data.id, to: "started" });
  await transitionJobStatus(o.actor, { id: j.data.id, to: "completed" });
  const inv = await createInvoiceFromJob(o.actor, { jobId: j.data.id });
  if (!inv.ok) throw new Error(inv.error.message);
  return { ...o, customerId: c.data.id, jobId: j.data.id, invoiceId: inv.data.id };
}

describe("invoices & manual payments", () => {
  it("issue → partial payment → final payment with tip; books balance and reports agree", async () => {
    const { actor, invoiceId, jobId } = await completedJob();
    // can't invoice the same job twice
    expect((await createInvoiceFromJob(actor, { jobId })).ok).toBe(false);
    await issueInvoice(actor, { id: invoiceId });
    let inv = await getInvoice(actor, invoiceId);
    expect(inv.invoice.status).toBe("open");
    expect(inv.invoice.totalCents).toBe(23000);

    const over = await recordPayment(actor, { invoiceId, amount: "300", method: "cash" });
    expect(over.ok).toBe(false);

    expect((await recordPayment(actor, { invoiceId, amount: "100", method: "etransfer", reference: "ET-1" })).ok).toBe(true);
    inv = await getInvoice(actor, invoiceId);
    expect(inv.invoice.status).toBe("partially_paid");
    expect(inv.balanceCents).toBe(13000);
    expect((await getJob(actor, jobId)).job.paymentStatus).toBe("partial");

    expect((await recordPayment(actor, { invoiceId, amount: "130", tip: "20", method: "cash" })).ok).toBe(true);
    inv = await getInvoice(actor, invoiceId);
    expect(inv.invoice.status).toBe("paid");
    expect(inv.invoice.tipCents).toBe(2000);
    expect((await getJob(actor, jobId)).job.paymentStatus).toBe("paid");

    expect((await trialBalance(actor)).balanced).toBe(true);
    const pl = await profitAndLoss(actor, yearAgo, tomorrow);
    expect(pl.revenueCents).toBe(20000);
    expect(pl.netProfitCents).toBe(20000);
    const hst = await hstReport(actor, yearAgo, tomorrow);
    expect(hst.taxCollectedCents).toBe(3000);
    const bs = await balanceSheet(actor, tomorrow);
    expect(bs.totalAssetsCents).toBe(bs.totalLiabilitiesCents + bs.totalEquityCents);
    expect(bs.assets.find((a) => a.name === "Accounts receivable")).toBeUndefined(); // fully collected
    expect(bs.liabilities.find((l) => l.name === "Tips owed to crew")?.amountCents).toBe(2000);
    const cf = await cashFlow(actor, yearAgo, tomorrow);
    expect(cf.inflowCents).toBe(25000);
  });

  it("partial refund reduces revenue and tax proportionally; payment can't be over-refunded", async () => {
    const { actor, invoiceId, jobId } = await completedJob();
    const pay = await recordPayment(actor, { invoiceId, amount: "230", method: "card" });
    if (!pay.ok) throw new Error();
    const r = await refundPayment(actor, { paymentId: pay.data.id, amount: "46", reason: "Missed a window" });
    expect(r.ok).toBe(true);
    expect((await refundPayment(actor, { paymentId: pay.data.id, amount: "200", reason: "too much" })).ok).toBe(false);
    const pl = await profitAndLoss(actor, yearAgo, tomorrow);
    expect(pl.refundsCents).toBe(4000);
    expect(pl.netRevenueCents).toBe(16000);
    expect((await hstReport(actor, yearAgo, tomorrow)).taxCollectedCents).toBe(2400);
    const inv = await getInvoice(actor, invoiceId);
    expect(inv.invoice.amountRefundedCents).toBe(4600);
    expect(inv.invoice.status).toBe("paid");
    expect((await getJob(actor, jobId)).job.paymentStatus).toBe("paid");
    // full refund marks the job refunded
    await refundPayment(actor, { paymentId: pay.data.id, amount: "184", reason: "Cancelled" });
    expect((await getJob(actor, jobId)).job.paymentStatus).toBe("refunded");
    expect((await trialBalance(actor)).balanced).toBe(true);
  });

  it("void reverses the invoice; invoices with payments can't be voided", async () => {
    const { actor, invoiceId } = await completedJob();
    await issueInvoice(actor, { id: invoiceId });
    const ok = await voidInvoice(actor, { id: invoiceId, reason: "Wrong customer" });
    expect(ok.ok).toBe(true);
    const pl = await profitAndLoss(actor, yearAgo, tomorrow);
    expect(pl.revenueCents).toBe(0);
    expect((await receivablesAging(actor, today)).every((b) => b.amountCents === 0)).toBe(true);

    const second = await completedJob();
    await recordPayment(second.actor, { invoiceId: second.invoiceId, amount: "50", method: "cash" });
    const blocked = await voidInvoice(second.actor, { id: second.invoiceId, reason: "Nope" });
    expect(blocked.ok).toBe(false);
  });

  it("draft invoices aren't public; issued ones are and get marked viewed", async () => {
    const { actor, invoiceId } = await completedJob();
    const inv = await getInvoice(actor, invoiceId);
    expect(await getPublicInvoice(inv.invoice.publicToken)).toBeNull();
    await issueInvoice(actor, { id: invoiceId });
    const pub = await getPublicInvoice(inv.invoice.publicToken);
    expect(pub?.balanceCents).toBe(23000);
    expect((await getInvoice(actor, invoiceId)).invoice.viewedAt).not.toBeNull();
  });
});

describe("books integrity", () => {
  it("the database rejects an unbalanced journal entry and the app can't delete payments", async () => {
    const { actor, invoiceId } = await completedJob();
    await recordPayment(actor, { invoiceId, amount: "10", method: "cash" });
    const [line] = await systemDb().select().from(journalLines).limit(1);
    await expectDbError(
      systemDb().transaction(async (tx) => {
        await tx.insert(journalLines).values({ organizationId: actor.organizationId, entryId: line.entryId, accountId: line.accountId, debitCents: 1 });
      }),
      /does not balance/,
    );
    await expectDbError(
      withTenant({ organizationId: actor.organizationId, userId: actor.userId }, (tx) => tx.delete(payments)),
      /permission denied/,
    );
  });
});

describe("card payments via provider webhooks", () => {
  afterEach(() => setPaymentProviderForTests(null));

  const fake: PaymentProvider = {
    name: "stripe",
    isConfigured: () => true,
    createCheckout: async (req) => ({ url: `https://checkout.test/${req.invoiceId}`, ref: `cs_${req.invoiceId.slice(0, 8)}` }),
    refund: async () => ({ ref: `re_${Math.random().toString(36).slice(2)}`, status: "pending" }),
    parseWebhook: async () => {
      throw new Error("not used");
    },
  };

  it("checkout creates a pending payment; only a verified event marks it paid; duplicates are ignored", async () => {
    setPaymentProviderForTests(fake);
    const { actor, invoiceId, customerId } = await completedJob();
    await issueInvoice(actor, { id: invoiceId });
    const inv = await getInvoice(actor, invoiceId);
    const url = await startCardCheckout(inv.invoice.publicToken, 1500, { saveCard: true });
    expect(url).toContain("checkout.test");
    let fresh = await getInvoice(actor, invoiceId);
    expect(fresh.invoice.status).toBe("open"); // nothing paid until the provider confirms
    expect(fresh.payments[0].payment.status).toBe("pending");

    const ev = {
      kind: "payment.succeeded" as const,
      eventId: "evt_1",
      organizationId: actor.organizationId,
      invoiceId,
      checkoutRef: `cs_${invoiceId.slice(0, 8)}`,
      paymentRef: "pi_123",
      amountCents: 23000,
      tipCents: 1500,
      feeCents: 700,
      at: new Date(),
      providerCustomerId: "cus_1",
    };
    expect(await handleProviderEvent("stripe", "evt_1", "checkout.session.completed", {}, ev)).toBe("processed");
    expect(await handleProviderEvent("stripe", "evt_1", "checkout.session.completed", {}, ev)).toBe("duplicate");
    // same payment delivered again under a different event id doesn't double count
    expect(await handleProviderEvent("stripe", "evt_1b", "payment_intent.succeeded", {}, { ...ev, eventId: "evt_1b" })).toBe("processed");
    fresh = await getInvoice(actor, invoiceId);
    expect(fresh.invoice.status).toBe("paid");
    expect(fresh.invoice.amountPaidCents).toBe(23000);
    expect(fresh.payments).toHaveLength(1);
    // a late "failed" event never downgrades a confirmed payment
    await handleProviderEvent("stripe", "evt_2", "payment_intent.payment_failed", {}, { kind: "payment.failed", eventId: "evt_2", organizationId: actor.organizationId, invoiceId, checkoutRef: null, paymentRef: "pi_123", amountCents: 24500, reason: "declined", at: new Date() });
    expect((await getInvoice(actor, invoiceId)).payments[0].payment.status).toBe("succeeded");
    // card saved with consent
    const [{ card_on_file }] = await systemDb().execute<{ card_on_file: boolean }>(sql`select card_on_file from customers where id = ${customerId}`);
    expect(card_on_file).toBe(true);
    // processing fee recorded
    const pl = await profitAndLoss(actor, yearAgo, tomorrow);
    expect(pl.operatingExpensesCents).toBe(700);
    expect((await trialBalance(actor)).balanced).toBe(true);
  });

  it("failed card payment is recorded and leaves the invoice open", async () => {
    setPaymentProviderForTests(fake);
    const { actor, invoiceId } = await completedJob();
    await issueInvoice(actor, { id: invoiceId });
    await handleProviderEvent("stripe", "evt_f", "payment_intent.payment_failed", {}, { kind: "payment.failed", eventId: "evt_f", organizationId: actor.organizationId, invoiceId, checkoutRef: null, paymentRef: "pi_bad", amountCents: 23000, reason: "Card declined", at: new Date() });
    const inv = await getInvoice(actor, invoiceId);
    expect(inv.invoice.status).toBe("open");
    expect(inv.payments[0].payment.status).toBe("failed");
    expect(inv.payments[0].payment.failureReason).toBe("Card declined");
  });

  it("refunds from the Stripe dashboard and lost disputes are booked", async () => {
    const { actor, invoiceId } = await completedJob();
    await issueInvoice(actor, { id: invoiceId });
    const base = { organizationId: actor.organizationId, invoiceId, checkoutRef: null, paymentRef: "pi_9", amountCents: 23000, tipCents: 0, feeCents: null, at: new Date() };
    setPaymentProviderForTests(fake);
    await handleProviderEvent("stripe", "e1", "payment_intent.succeeded", {}, { kind: "payment.succeeded", eventId: "e1", ...base });
    await handleProviderEvent("stripe", "e2", "refund.created", {}, { kind: "refund.updated", eventId: "e2", paymentRef: "pi_9", refundRef: "re_1", amountCents: 2300, status: "pending", at: new Date() });
    expect((await profitAndLoss(actor, yearAgo, tomorrow)).refundsCents).toBe(0); // pending isn't booked
    await handleProviderEvent("stripe", "e3", "refund.updated", {}, { kind: "refund.updated", eventId: "e3", paymentRef: "pi_9", refundRef: "re_1", amountCents: 2300, status: "succeeded", at: new Date() });
    await handleProviderEvent("stripe", "e3b", "refund.updated", {}, { kind: "refund.updated", eventId: "e3b", paymentRef: "pi_9", refundRef: "re_1", amountCents: 2300, status: "succeeded", at: new Date() });
    expect((await profitAndLoss(actor, yearAgo, tomorrow)).refundsCents).toBe(2000);
    await handleProviderEvent("stripe", "e4", "charge.dispute.created", {}, { kind: "dispute.updated", eventId: "e4", paymentRef: "pi_9", disputeRef: "dp_1", amountCents: 5000, status: "needs_response", reason: "fraudulent", evidenceDueBy: new Date(), closed: false, at: new Date() });
    await handleProviderEvent("stripe", "e5", "charge.dispute.closed", {}, { kind: "dispute.updated", eventId: "e5", paymentRef: "pi_9", disputeRef: "dp_1", amountCents: 5000, status: "lost", reason: "fraudulent", evidenceDueBy: null, closed: true, at: new Date() });
    expect((await profitAndLoss(actor, yearAgo, tomorrow)).refundsCents).toBe(2000 + Math.round(5000 - Math.round((5000 * 3000) / 23000)));
    expect((await trialBalance(actor)).balanced).toBe(true);
    const evs = await systemDb().select().from(webhookEvents);
    expect(evs.every((e) => e.processedAt)).toBe(true);
  });

  it("Stripe webhook signatures are verified with the real SDK", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret";
    const payload = JSON.stringify({
      id: "evt_sig",
      object: "event",
      type: "checkout.session.completed",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: "cs_x", object: "checkout.session", payment_status: "paid", amount_total: 11500, payment_intent: "pi_x", customer: null, metadata: { organization_id: "o", invoice_id: "i", tip_cents: "1500" } } },
    });
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_test_secret" });
    const parsed = await stripeProvider.parseWebhook(payload, header);
    expect(parsed.normalized).toMatchObject({ kind: "payment.succeeded", paymentRef: "pi_x", amountCents: 10000, tipCents: 1500, invoiceId: "i" });
    await expect(stripeProvider.parseWebhook(payload, header.replace(/v1=[a-f0-9]+/, "v1=deadbeef"))).rejects.toThrow();
    await expect(stripeProvider.parseWebhook(payload.replace("11500", "1"), header)).rejects.toThrow();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it("card checkout refuses when Stripe isn't connected", async () => {
    const { actor, invoiceId } = await completedJob();
    await issueInvoice(actor, { id: invoiceId });
    const inv = await getInvoice(actor, invoiceId);
    await expect(startCardCheckout(inv.invoice.publicToken, 0, { saveCard: false })).rejects.toThrow(/aren't set up/);
  });
});

describe("expenses", () => {
  it("records HST input tax credits; corrections and deletes reverse cleanly", async () => {
    const { actor, invoiceId } = await completedJob();
    await issueInvoice(actor, { id: invoiceId });
    const cats = await listExpenseCategories(actor);
    const supplies = cats.find((c) => c.name === "Chemicals & supplies")!;
    const e = await createExpense(actor, { vendor: "Home Depot", categoryId: supplies.id, amount: "100", tax: "15", incurredOn: today });
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    let hst = await hstReport(actor, yearAgo, tomorrow);
    expect(hst.inputTaxCreditsCents).toBe(1500);
    expect(hst.netTaxCents).toBe(3000 - 1500);
    let pl = await profitAndLoss(actor, yearAgo, tomorrow);
    expect(pl.operatingExpensesCents).toBe(10000);

    expect((await updateExpense(actor, { id: e.data.id, vendor: "Home Depot", categoryId: supplies.id, amount: "80", tax: "12", incurredOn: today })).ok).toBe(true);
    expect((await updateExpense(actor, { id: e.data.id, vendor: "Home Depot", categoryId: supplies.id, amount: "90", tax: "13.5", incurredOn: today })).ok).toBe(true);
    pl = await profitAndLoss(actor, yearAgo, tomorrow);
    expect(pl.operatingExpensesCents).toBe(9000);
    hst = await hstReport(actor, yearAgo, tomorrow);
    expect(hst.inputTaxCreditsCents).toBe(1350);

    expect((await deleteExpense(actor, { id: e.data.id })).ok).toBe(true);
    pl = await profitAndLoss(actor, yearAgo, tomorrow);
    expect(pl.operatingExpensesCents).toBe(0);
    expect((await trialBalance(actor)).balanced).toBe(true);
  });

  it("rejects tax greater than the amount", async () => {
    const { actor } = await completedJob();
    const cats = await listExpenseCategories(actor);
    const r = await createExpense(actor, { vendor: "X", categoryId: cats[0].id, amount: "10", tax: "20", incurredOn: today });
    expect(r.ok).toBe(false);
  });
});

void eq;

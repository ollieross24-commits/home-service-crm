import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations, payments } from "@/server/db/schema";
import { applyBillingUpdate, billingState, connectStripe, planOverview, refreshStripeAccount, setPlanCancelled, startSubscription } from "@/server/domain/billing";
import { cardAccountFor, handleProviderEvent, startCardCheckout } from "@/server/domain/payments";
import { createCustomer } from "@/server/domain/customers";
import { createInvoice, issueInvoice } from "@/server/domain/invoices";
import { setBillingProviderForTests, type BillingProvider } from "@/server/integrations/billing";
import { setConnectProviderForTests, type ConnectProvider } from "@/server/integrations/payments/connect";
import { setPaymentProviderForTests, type CheckoutRequest, type PaymentProvider } from "@/server/integrations/payments";
import { addMember, createOrgWithOwner } from "../support/factories";

const checkouts: { customerId: string; trialEnd: Date | null }[] = [];
const billing: BillingProvider = {
  isConfigured: () => true,
  ensureCustomer: async (o) => o.customerId ?? `cus_${o.id.slice(0, 8)}`,
  createCheckout: async (o) => (checkouts.push({ customerId: o.customerId, trialEnd: o.trialEnd }), "https://checkout.stripe.test/sub"),
  createPortal: async () => "https://billing.stripe.test/portal",
  parseWebhook: () => null,
  extraBusinessPrice: async () => null,
  setExtraBusinesses: async () => {},
};
const connect: ConnectProvider = {
  isConfigured: () => true,
  createAccount: async (o) => `acct_${o.organizationId.slice(0, 8)}`,
  onboardingLink: async (a) => `https://connect.stripe.test/${a}`,
  dashboardLink: async () => null,
  getAccount: async () => ({ chargesEnabled: true, detailsSubmitted: true }),
};
const sessions: CheckoutRequest[] = [];
const pay: PaymentProvider = {
  name: "stripe",
  isConfigured: () => true,
  createCheckout: async (req) => (sessions.push(req), { url: "https://checkout.stripe.test/pay", ref: `cs_${Math.random().toString(36).slice(2)}` }),
  refund: async () => ({ ref: "re_x", status: "pending" }),
  parseWebhook: async () => {
    throw new Error("unused");
  },
};
afterEach(() => {
  setBillingProviderForTests(null);
  setConnectProviderForTests(null);
  setPaymentProviderForTests(null);
});

/** The first business on an install is the platform owner's (exempt); create it so the next one is a normal sign-up. */
async function signup() {
  const [{ n }] = await systemDb().execute<{ n: number }>("select count(*)::int as n from organizations" as never);
  if (n === 0) await createOrgWithOwner("Platform Owner");
  return createOrgWithOwner();
}
const orgRow = async (id: string) => (await systemDb().select().from(organizations).where(eq(organizations.id, id)))[0];
let n = 0;
const sub = (orgId: string, customerId: string, status: string, extra: Partial<Parameters<typeof applyBillingUpdate>[0]> = {}) =>
  applyBillingUpdate({ eventId: `evt_b_${++n}_${Math.random()}`, type: "customer.subscription.updated", organizationId: orgId, customerId, subscriptionId: "sub_1", status, periodEnd: new Date(Date.now() + 30 * 86400_000), trialEnd: null, ...extra }, {});

describe("CRM subscription", () => {
  it("new businesses get a 14-day trial; billing only blocks access once it's switched on", async () => {
    const o = await signup();
    const row = await orgRow(o.actor.organizationId);
    expect(row.billingStatus).toBe("trialing");
    expect(Math.round((row.trialEndsAt!.getTime() - Date.now()) / 86400_000)).toBe(14);
    const ended = { ...row, trialEndsAt: new Date(Date.now() - 1000) };
    expect(billingState(ended).allowed).toBe(true); // billing not configured in tests → never blocks
    setBillingProviderForTests(billing);
    expect(billingState(ended)).toMatchObject({ allowed: false, message: "Your free trial has ended" });
    expect(billingState(row)).toMatchObject({ allowed: true, trialDaysLeft: 14 });
    expect(billingState({ ...row, billingStatus: "past_due" }).allowed).toBe(true); // grace while Stripe retries
    expect(billingState({ ...row, billingStatus: "canceled" }).allowed).toBe(false);
    expect(billingState({ ...row, billingStatus: "exempt" }).allowed).toBe(true);
  });

  it("subscribing keeps remaining trial days; Stripe webhooks activate, flag failed payments and cancel — once each", async () => {
    setBillingProviderForTests(billing);
    const o = await signup();
    const url = await startSubscription(o.actor);
    expect(url).toMatch(/checkout/);
    expect(checkouts.at(-1)!.trialEnd).not.toBeNull();
    const cus = (await orgRow(o.actor.organizationId)).billingCustomerId!;
    expect(await sub(o.actor.organizationId, cus, "active")).toBe("active");
    expect((await orgRow(o.actor.organizationId)).billingStatus).toBe("active");
    await sub(o.actor.organizationId, cus, "past_due");
    expect((await orgRow(o.actor.organizationId)).billingStatus).toBe("past_due");
    await sub(o.actor.organizationId, cus, "canceled");
    expect((await orgRow(o.actor.organizationId)).billingStatus).toBe("canceled");
    const ev = { eventId: "evt_dup_" + Math.random(), type: "customer.subscription.updated", organizationId: o.actor.organizationId, customerId: cus, subscriptionId: "sub_1", status: "active", periodEnd: null, trialEnd: null };
    expect(await applyBillingUpdate(ev, {})).toBe("active");
    expect(await applyBillingUpdate(ev, {})).toBe("duplicate");
  });

  it("a subscription event can't change another business; only owners can subscribe; exempt businesses are never touched", async () => {
    setBillingProviderForTests(billing);
    const a = await signup();
    const b = await signup();
    await startSubscription(a.actor);
    await startSubscription(b.actor);
    const cusB = (await orgRow(b.actor.organizationId)).billingCustomerId!;
    expect(await sub(a.actor.organizationId, cusB, "canceled")).toBe("customer_mismatch");
    expect((await orgRow(a.actor.organizationId)).billingStatus).toBe("trialing");
    const office = await addMember(a.actor, "office", "Olive Office");
    await expect(startSubscription(office.actor)).rejects.toThrow();
    await systemDb().update(organizations).set({ billingStatus: "exempt" }).where(eq(organizations.id, a.actor.organizationId));
    expect(await sub(a.actor.organizationId, (await orgRow(a.actor.organizationId)).billingCustomerId!, "canceled")).toBe("exempt");
  });
});

describe("Plan settings", () => {
  it("shows the plan, the next size up and the other plans; owners can cancel at period end and undo it", async () => {
    const cancels: [string, boolean][] = [];
    let cancelAtPeriodEnd = false;
    setBillingProviderForTests({
      ...billing,
      getSubscription: async () => ({ cancelAtPeriodEnd, periodEnd: new Date(Date.now() + 20 * 86400_000) }),
      setCancelAtPeriodEnd: async (id, c) => {
        cancels.push([id, c]);
        cancelAtPeriodEnd = c;
      },
    });
    const a = await signup();
    let p = await planOverview(a.actor);
    expect(p.status).toBe("trialing");
    expect(p.plan.key).toBe("squall_service_solo");
    expect(p.next).toEqual({ name: "Service · Team", from: 2 });
    expect(p.plans.filter((x) => x.current).map((x) => x.key)).toEqual(["squall_service_solo"]);
    expect(p.subscription).toBeNull();
    await expect(setPlanCancelled(a.actor, true)).rejects.toThrow(/no subscription/);

    await startSubscription(a.actor);
    await sub(a.actor.organizationId, (await orgRow(a.actor.organizationId)).billingCustomerId!, "active");
    await systemDb().update(organizations).set({ discountPercent: 50, discountUntil: null }).where(eq(organizations.id, a.actor.organizationId));
    p = await planOverview(a.actor);
    expect(p.status).toBe("active");
    expect(p.discountPercent).toBe(50);
    expect(p.subscription?.cancelAtPeriodEnd).toBe(false);

    const office = await addMember(a.actor, "office", "Olive Office");
    await expect(setPlanCancelled(office.actor, true)).rejects.toThrow();
    expect((await planOverview(a.actor)).plan.key).toBe("squall_service_team");

    await setPlanCancelled(a.actor, true);
    expect((await planOverview(a.actor)).subscription?.cancelAtPeriodEnd).toBe(true);
    await setPlanCancelled(a.actor, false);
    expect(cancels).toEqual([["sub_1", true], ["sub_1", false]]);

    const v = await createOrgWithOwner("Vend Co", ["vending"]);
    const pv = await planOverview(v.actor);
    expect(pv.plan.key).toBe("squall_vending");
    expect(pv.next).toBeNull();
    expect(pv.plans.find((x) => x.key === "squall_service_solo")?.howTo).toBe("For service businesses.");
  });
});

describe("Stripe Connect (each business's own Stripe)", () => {
  it("customers' card payments go to the business's own connected account — never the platform's", async () => {
    setPaymentProviderForTests(pay);
    setConnectProviderForTests(connect);
    const o = await signup();
    const c = await createCustomer.orThrow(o.actor, { firstName: "Card", lastName: "Payer", email: "cp@example.com" } as never);
    const inv = await createInvoice.orThrow(o.actor, { customerId: c.id, items: [{ serviceId: null, name: "Windows", quantity: 1, unitPriceCents: 10000, taxRateBps: 1500, optional: false, selected: true }] } as never);
    await issueInvoice.orThrow(o.actor, { id: inv.id });
    const [{ publicToken }] = await systemDb().execute<{ publicToken: string }>(`select public_token as "publicToken" from invoices where id = '${inv.id}'` as never);
    // not connected → no card payments (a trialing business must not use the platform's account)
    expect(cardAccountFor(await orgRow(o.actor.organizationId))).toBeNull();
    await expect(startCardCheckout(publicToken, 0, { saveCard: false })).rejects.toThrow(/aren't set up/);
    // connect + Stripe enables charges
    expect(await connectStripe(o.actor)).toMatch(/connect\.stripe\.test\/acct_/);
    const acct = (await orgRow(o.actor.organizationId)).stripeAccountId!;
    expect(cardAccountFor(await orgRow(o.actor.organizationId))).toBeNull(); // details not submitted yet
    await refreshStripeAccount(o.actor);
    expect(cardAccountFor(await orgRow(o.actor.organizationId))).toEqual({ account: acct });
    await startCardCheckout(publicToken, 0, { saveCard: false });
    expect(sessions.at(-1)!.stripeAccount).toBe(acct);
    const [p] = await systemDb().select().from(payments).where(eq(payments.invoiceId, inv.id));
    expect(p.providerAccount).toBe(acct);
    // a payment event from the wrong account (e.g. the platform account) is ignored; the right one is applied
    const ev = { kind: "payment.succeeded" as const, eventId: "evt_c1_" + Math.random(), organizationId: o.actor.organizationId, invoiceId: inv.id, checkoutRef: p.providerCheckoutRef, paymentRef: "pi_conn_" + Math.random(), amountCents: 11500, tipCents: 0, feeCents: null, at: new Date() };
    await handleProviderEvent("stripe", ev.eventId, "checkout.session.completed", {}, ev, null);
    expect((await systemDb().select().from(payments).where(eq(payments.id, p.id)))[0].status).toBe("pending");
    await handleProviderEvent("stripe", ev.eventId + "b", "checkout.session.completed", {}, { ...ev, eventId: ev.eventId + "b" }, acct);
    expect((await systemDb().select().from(payments).where(eq(payments.id, p.id)))[0].status).toBe("succeeded");
  });

  it("account.updated webhooks keep the connection status current", async () => {
    setConnectProviderForTests(connect);
    const o = await signup();
    await connectStripe(o.actor);
    const acct = (await orgRow(o.actor.organizationId)).stripeAccountId!;
    await handleProviderEvent("stripe", "evt_acct_" + Math.random(), "account.updated", {}, { kind: "account.updated", eventId: "x", accountId: acct, chargesEnabled: true, detailsSubmitted: true }, acct);
    expect((await orgRow(o.actor.organizationId)).stripeChargesEnabled).toBe(true);
  });
});

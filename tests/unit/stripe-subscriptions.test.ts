import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type RealStripe from "stripe";

/** What was sent to Stripe, and what it answers. Webhook signatures are checked by the real code. */
const stripe = vi.hoisted(() => ({ calls: [] as [string, ...unknown[]][], answers: {} as Record<string, unknown> }));
vi.mock("stripe", async (orig) => {
  const Real = (await orig<{ default: typeof RealStripe }>()).default;
  const at = (path: string): unknown =>
    new Proxy(() => {}, {
      get: (_, k) => (typeof k === "string" ? at(path ? `${path}.${k}` : k) : undefined),
      apply: async (_t, _s, args) => {
        stripe.calls.push([path, ...args]);
        const a = stripe.answers[path];
        if (a instanceof Error) throw a;
        return a;
      },
    });
  return { default: Object.assign(function () { return at(""); }, { webhooks: Real.webhooks }) };
});

const { stripeProvider: p } = await import("@/server/integrations/payments/stripe");
const { stripeBilling } = await import("@/server/integrations/billing");
const Real = (await vi.importActual<{ default: typeof RealStripe }>("stripe")).default;

const KEYS = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_shop", STRIPE_BILLING_WEBHOOK_SECRET: "whsec_bill" };
const old = Object.fromEntries(Object.keys(KEYS).map((k) => [k, process.env[k]]));
beforeAll(() => void Object.assign(process.env, KEYS));
afterAll(() => Object.entries(old).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v))));
beforeEach(() => {
  stripe.calls.length = 0;
  stripe.answers = {};
});

const REQ = { organizationId: "org", orderId: "ord", buyerEmail: "b@x.test", amountCents: 17250, currency: "CAD", description: "Order", details: "Setup", successUrl: "https://s.test/ok", cancelUrl: "https://s.test/no", expiresAt: new Date(2e12), stripeAccount: null, repeat: { every: "month" as const, cents: 11500, name: "Care" } };
const sent = (path: string) => stripe.calls.filter((c) => c[0] === path).map((c) => c[1] as Record<string, never>);

describe("the first payment", () => {
  beforeEach(() => void (stripe.answers = { "checkout.sessions.create": { id: "cs_1", url: "https://checkout.test" }, "coupons.create": { id: "co_1" } }));
  it("charges the one-time part once, next to the part that repeats", async () => {
    await p.createOrderCheckout!(REQ);
    const [s] = sent("checkout.sessions.create") as unknown as [RealStripe.Checkout.SessionCreateParams];
    expect(s.mode).toBe("subscription");
    expect(s.line_items!.map((l) => [l.price_data!.unit_amount, l.price_data!.recurring?.interval ?? null])).toEqual([[11500, "month"], [5750, null]]);
    // The business's id on the subscription would read as Squall's own bill to that business.
    expect(s.subscription_data!.metadata).toEqual({ squall: "shop", order_id: "ord" });
    expect(sent("coupons.create")).toHaveLength(0);
  });
  it("takes a code off the first bill only", async () => {
    await p.createOrderCheckout!({ ...REQ, amountCents: 0 });
    expect(sent("coupons.create")[0]).toMatchObject({ amount_off: 11500, duration: "once", max_redemptions: 1 });
    expect(sent("checkout.sessions.create")[0]).toMatchObject({ discounts: [{ coupon: "co_1" }] });
  });
});

describe("reading one", () => {
  const sub = { id: "sub_1", customer: "cus_1", metadata: { order_id: "ord", squall: "shop" }, status: "active", cancel_at_period_end: false, cancel_at: null, items: { data: [{ current_period_end: 2e9 }] } };
  const inv = (id: string, at: number) => ({ id, amount_paid: 11500, currency: "cad", created: at, status_transitions: { paid_at: at }, payments: { data: [{ payment: { payment_intent: `pi_${id}` } }] } });
  it("lists the paid bills oldest first, with what's needed to refund them", async () => {
    stripe.answers = { "subscriptions.retrieve": sub, "invoices.list": { data: [inv("in_2", 200), inv("in_1", 100)] } };
    expect(await p.readSubscription!("sub_1", null)).toMatchObject({ orderId: "ord", customerRef: "cus_1", status: "active", stopping: false, paid: [{ ref: "in_1", paymentRef: "pi_in_1" }, { ref: "in_2" }] });
  });
  it.each([["past_due", "late"], ["unpaid", "late"], ["canceled", "ended"], ["trialing", "active"]])("%s is %s", async (status, is) => {
    stripe.answers = { "subscriptions.retrieve": { ...sub, status, ended_at: 1000 }, "invoices.list": { data: [] } };
    expect((await p.readSubscription!("sub_1", null))!.status).toBe(is);
  });
  it("tells not found from not reachable", async () => {
    stripe.answers = { "subscriptions.retrieve": Object.assign(new Error("no"), { code: "resource_missing" }) };
    expect(await p.readSubscription!("sub_1", null)).toBeNull();
    stripe.answers = { "subscriptions.retrieve": new Error("timeout") };
    await expect(p.readSubscription!("sub_1", null)).rejects.toThrow("timeout");
  });
  it("uses a new card only when there is one, and pays what's open with it", async () => {
    stripe.answers = { "subscriptions.retrieve": { ...sub, default_payment_method: "pm_old" }, "customers.retrieve": { invoice_settings: { default_payment_method: "pm_old" } }, "invoices.list": { data: [{ id: "in_open" }] } };
    expect(await p.useNewCard!("sub_1", null)).toBe(false);
    expect(sent("invoices.pay")).toHaveLength(0);
    stripe.answers["customers.retrieve"] = { invoice_settings: { default_payment_method: "pm_new" } };
    stripe.answers["invoices.pay"] = new Error("declined");
    expect(await p.useNewCard!("sub_1", null)).toBe(true);
    expect(stripe.calls.find((c) => c[0] === "invoices.pay")!.slice(1, 3)).toEqual(["in_open", { payment_method: "pm_new" }]);
  });
  it("lets the card page change the card and nothing else", async () => {
    stripe.answers = { "billingPortal.configurations.list": { data: [{ id: "bpc_other", metadata: {} }] }, "billingPortal.configurations.create": { id: "bpc_1" }, "billingPortal.sessions.create": { url: "https://billing.test" } };
    await p.changeCardPage!("cus_1", { back: "https://s.test/o", done: "https://s.test/o/card" }, null);
    expect(sent("billingPortal.configurations.create")[0]).toMatchObject({ features: { payment_method_update: { enabled: true } } });
    expect(Object.keys((sent("billingPortal.configurations.create")[0] as unknown as { features: object }).features)).toEqual(["payment_method_update"]);
    expect(sent("billingPortal.sessions.create")[0]).toMatchObject({ customer: "cus_1", configuration: "bpc_1", flow_data: { type: "payment_method_update" } });
  });
});

describe("messages from Stripe", () => {
  const event = (type: string, object: object) => JSON.stringify({ id: "evt_1", object: "event", type, created: 1000, data: { object } });
  const shop = async (type: string, object: object) => {
    const raw = event(type, object);
    return (await p.parseWebhook(raw, Real.webhooks.generateTestHeaderString({ payload: raw, secret: KEYS.STRIPE_WEBHOOK_SECRET }))).normalized;
  };
  const own = async (type: string, object: object) => {
    const raw = event(type, object);
    return stripeBilling.parseWebhook(raw, Real.webhooks.generateTestHeaderString({ payload: raw, secret: KEYS.STRIPE_BILLING_WEBHOOK_SECRET }));
  };
  const bill = (metadata: object) => ({ id: "in_1", parent: { subscription_details: { subscription: "sub_1", metadata } } });
  it("keeps the shop's subscriptions and Squall's own apart, both ways", async () => {
    for (const type of ["invoice.paid", "invoice.payment_failed"]) {
      expect(await shop(type, bill({ squall: "shop" }))).toMatchObject({ kind: "subscription.changed", subscriptionRef: "sub_1" });
      expect((await shop(type, bill({ organization_id: "org" }))).kind).toBe("ignored");
    }
    const sub = (metadata: object) => ({ id: "sub_1", customer: "cus_1", status: "active", metadata, items: { data: [] } });
    for (const type of ["customer.subscription.updated", "customer.subscription.deleted"]) {
      expect(await shop(type, sub({ squall: "shop" }))).toMatchObject({ kind: "subscription.changed" });
      expect((await shop(type, sub({ organization_id: "org" }))).kind).toBe("ignored");
      expect(await own(type, sub({ squall: "shop" }))).toBeNull();
      expect(await own(type, sub({ organization_id: "org" }))).toMatchObject({ organizationId: "org" });
    }
    expect(await own("checkout.session.completed", { id: "cs_1", mode: "subscription", metadata: { squall: "shop", organization_id: "org" }, subscription: "sub_1" })).toBeNull();
  });
  it("takes a free first payment as paid only for a subscription", async () => {
    const s = { id: "cs_1", mode: "subscription", payment_status: "no_payment_required", amount_total: 0, currency: "cad", subscription: "sub_1", metadata: { order_id: "ord" } };
    expect(await shop("checkout.session.completed", s)).toMatchObject({ kind: "payment.succeeded", orderId: "ord", subscriptionRef: "sub_1", amountCents: 0 });
    expect((await shop("checkout.session.completed", { ...s, mode: "payment" })).kind).toBe("ignored");
    expect((await shop("checkout.session.completed", { ...s, payment_status: "unpaid" })).kind).toBe("ignored");
  });
});

import "server-only";
import Stripe from "stripe";
import { SQUALL_PLANS } from "@/lib/squall-plans";
import { getPlatform, setPlatform } from "../credentials";

export type SubscriptionUpdate = {
  eventId: string;
  type: string;
  organizationId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  /** Stripe subscription status */
  status: string | null;
  periodEnd: Date | null;
  trialEnd: Date | null;
};

export type PaidInvoice = {
  id: string;
  customerId: string | null;
  amountCents: number;
  currency: string;
  paidAt: Date;
  /** The part of amountCents that isn't tax. */
  beforeTaxCents?: number;
  /** Stripe's ids for the payments behind the invoice (only when asked for). A refund names one of these. */
  paymentRefs?: string[];
};
/** Money that went back to a business: a refund, or a card dispute the platform lost. */
export type MoneyBack = { paymentRef: string; cents: number };

/** The platform charging businesses for the CRM (Stripe Billing on the platform's own account). */
export interface BillingProvider {
  isConfigured(): boolean;
  ensureCustomer(org: { id: string; name: string; email: string | null; customerId: string | null }): Promise<string>;
  createCheckout(o: { customerId: string; organizationId: string; trialEnd: Date | null; successUrl: string; cancelUrl: string; plan?: string; /** A client on an agency's own plan: this price instead of a Squall plan, plus a one-time setup fee. */ custom?: { name: string; cents: number; setupCents: number } | null; couponId?: string | null; extraBusinesses?: number }): Promise<string>;
  /**
   * Makes a percent-off coupon (for a number of months, or for good) and puts it on the running subscription if
   * there is one. Returns the coupon id so a later checkout can use it. percent null removes the discount.
   */
  setDiscount?(o: { subscriptionId: string | null; percent: number | null; months: number | null; label: string }): Promise<string | null>;
  createPortal(customerId: string, returnUrl: string): Promise<string>;
  /** The secondary plan each extra business name adds, or null when the platform hasn't set one. */
  extraBusinessPrice?(): Promise<{ amountCents: number; currency: string; interval: string } | null>;
  /** Sets how many extra businesses a live subscription carries (0 removes the line). */
  setExtraBusinesses?(subscriptionId: string, quantity: number): Promise<void>;
  parseWebhook(raw: string, signature: string | null): SubscriptionUpdate | null | Promise<SubscriptionUpdate | null>;
  /** Paid subscription invoices since a date, newest first: what businesses actually paid Squall. */
  listPaidInvoices?(since: Date, o?: { payments?: boolean }): Promise<PaidInvoice[]>;
  /** Refunds and lost disputes since a date, on any payment. */
  listMoneyBack?(since: Date): Promise<MoneyBack[]>;
  /** Moves a running subscription to another plan (when the team grows or shrinks past a size). */
  changePlan?(subscriptionId: string, plan: string): Promise<boolean>;
  /** Moves a running subscription onto a price of its own (a client on an agency's plan). */
  changeCustomPlan?(subscriptionId: string, plan: { name: string; cents: number }): Promise<void>;
  /** Whether a subscription is set to stop at the end of its period, and when that period ends. */
  getSubscription?(subscriptionId: string): Promise<{ cancelAtPeriodEnd: boolean; periodEnd: Date | null }>;
  /** Stops (or keeps) a subscription renewing at the end of the period it's in. */
  setCancelAtPeriodEnd?(subscriptionId: string, cancel: boolean): Promise<void>;
  /** Ends a subscription right away (the business was deleted). */
  cancelNow?(subscriptionId: string): Promise<void>;
}

/** Saved by "Turn on subscriptions": the webhook Stripe created for us, and its signing secret (encrypted). */
type BillingSetup = { endpointId: string; mode: "live" | "test"; at: string };

/** Whether Stripe's own key is a live or test key, without revealing it. */
export const stripeMode = () => (process.env.STRIPE_SECRET_KEY?.startsWith("sk_live") || process.env.STRIPE_SECRET_KEY?.startsWith("rk_live") ? "live" : "test");

/** The subscription prices, created once in Stripe and found again by their lookup keys. */
async function priceId(lookupKey: string | undefined) {
  const key = lookupKey ?? SQUALL_PLANS[1].key;
  const found = await client().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (found.data[0]) return found.data[0].id;
  if (process.env.STRIPE_BILLING_PRICE_ID) return process.env.STRIPE_BILLING_PRICE_ID;
  throw new Error("Subscription prices aren't set up yet");
}

let webhookSecret: string | null = null;

/** Whether subscriptions are switched on: either set up from the app (saved in the database) or by environment. */
export async function billingReady(): Promise<boolean> {
  if (override) return override.isConfigured();
  if (!process.env.STRIPE_SECRET_KEY) return false;
  if (process.env.STRIPE_BILLING_PRICE_ID && process.env.STRIPE_BILLING_WEBHOOK_SECRET) return true;
  const saved = await getPlatform<BillingSetup, { webhookSecret: string }>("billing").catch(() => null);
  webhookSecret = saved?.secret?.webhookSecret ?? null;
  return Boolean(webhookSecret);
}

export async function billingSetupInfo() {
  const saved = await getPlatform<BillingSetup>("billing").catch(() => null);
  return { keyPresent: Boolean(process.env.STRIPE_SECRET_KEY), mode: stripeMode(), fromEnv: Boolean(process.env.STRIPE_BILLING_PRICE_ID && process.env.STRIPE_BILLING_WEBHOOK_SECRET), saved: saved?.value ?? null };
}

/**
 * One click from the platform owner: creates the Squall product and its four monthly prices (reusing any that
 * already exist), and a webhook so Stripe tells us about subscriptions. Stripe only shows a webhook's signing
 * secret when it's created, so any older Squall webhook to the same address is replaced.
 */
export async function setUpBilling(webhookUrl: string) {
  const stripe = client();
  const existing = await stripe.prices.list({ lookup_keys: SQUALL_PLANS.map((p) => p.key), active: true, limit: 10 });
  const have = new Set(existing.data.map((p) => p.lookup_key));
  let productId = existing.data[0] ? (typeof existing.data[0].product === "string" ? existing.data[0].product : existing.data[0].product.id) : null;
  if (!productId) productId = (await stripe.products.create({ name: "Squall", description: "Field service CRM", metadata: { squall: "subscription" } })).id;
  for (const p of SQUALL_PLANS) {
    if (have.has(p.key)) continue;
    await stripe.prices.create({ product: productId, currency: "cad", unit_amount: p.cents, recurring: { interval: "month" }, lookup_key: p.key, nickname: `${p.name} (${p.people})` });
  }
  const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
  for (const h of hooks.data) if (h.url === webhookUrl && h.metadata?.squall === "billing") await stripe.webhookEndpoints.del(h.id);
  const hook = await stripe.webhookEndpoints.create({
    url: webhookUrl,
    enabled_events: ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"],
    description: "Squall subscriptions",
    metadata: { squall: "billing" },
  });
  if (!hook.secret) throw new Error("Stripe didn't return a webhook secret");
  await setPlatform("billing", { endpointId: hook.id, mode: stripeMode(), at: new Date().toISOString() } satisfies BillingSetup, { webhookSecret: hook.secret });
  webhookSecret = hook.secret;
  return { endpointId: hook.id, mode: stripeMode() };
}

const client = () => new Stripe(process.env.STRIPE_SECRET_KEY!);
/** Stripe gives a linked record as its id, or whole when expanded. */
const refId = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));

export const stripeBilling: BillingProvider = {
  isConfigured: () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_BILLING_PRICE_ID && process.env.STRIPE_BILLING_WEBHOOK_SECRET),
  async ensureCustomer(org) {
    if (org.customerId) {
      // A customer from Stripe test mode doesn't exist with live keys: make a new one.
      const found = await client()
        .customers.retrieve(org.customerId)
        .then((c) => !("deleted" in c && c.deleted))
        .catch((e: { code?: string }) => {
          if (e?.code === "resource_missing") return false;
          throw e;
        });
      if (found) return org.customerId;
    }
    const c = await client().customers.create({ name: org.name, email: org.email ?? undefined, metadata: { organization_id: org.id } });
    return c.id;
  },
  async createCheckout(o) {
    // Stripe needs a trial end at least 48 hours away; a shorter remaining trial just starts billing now.
    const trialEnd = o.trialEnd && o.trialEnd.getTime() > Date.now() + 49 * 3600_000 ? Math.floor(o.trialEnd.getTime() / 1000) : undefined;
    const s = await client().checkout.sessions.create({
      mode: "subscription",
      customer: o.customerId,
      client_reference_id: o.organizationId,
      line_items: [
        ...(o.custom
          ? [
              { price_data: { currency: "cad", unit_amount: o.custom.cents, recurring: { interval: "month" as const }, product_data: { name: o.custom.name } }, quantity: 1 },
              ...(o.custom.setupCents > 0 ? [{ price_data: { currency: "cad", unit_amount: o.custom.setupCents, product_data: { name: "Setup fee" } }, quantity: 1 }] : []),
            ]
          : [{ price: await priceId(o.plan), quantity: 1 }]),
        ...(o.extraBusinesses && process.env.STRIPE_BILLING_EXTRA_PRICE_ID ? [{ price: process.env.STRIPE_BILLING_EXTRA_PRICE_ID, quantity: o.extraBusinesses }] : []),
      ],
      subscription_data: { metadata: { organization_id: o.organizationId }, trial_end: trialEnd },
      metadata: { organization_id: o.organizationId },
      // A discount from Squall staff goes on automatically; otherwise people can type a promotion code.
      ...(o.couponId ? { discounts: [{ coupon: o.couponId }] } : { allow_promotion_codes: true }),
      success_url: o.successUrl,
      cancel_url: o.cancelUrl,
    });
    if (!s.url) throw new Error("Stripe didn't return a checkout link");
    return s.url;
  },
  async setDiscount(o) {
    const c = client();
    if (o.percent === null) {
      if (o.subscriptionId) await c.subscriptions.update(o.subscriptionId, { discounts: "" });
      return null;
    }
    const coupon = await c.coupons.create({
      percent_off: o.percent,
      ...(o.months ? { duration: "repeating" as const, duration_in_months: o.months } : { duration: "forever" as const }),
      name: o.label.slice(0, 40),
    });
    if (o.subscriptionId) await c.subscriptions.update(o.subscriptionId, { discounts: [{ coupon: coupon.id }] });
    return coupon.id;
  },
  async listPaidInvoices(since, o) {
    const out: PaidInvoice[] = [];
    const list = client().invoices.list({ status: "paid", created: { gte: Math.floor(since.getTime() / 1000) }, limit: 100, ...(o?.payments ? { expand: ["data.payments"] } : {}) });
    for await (const inv of list) {
      // Only subscription bills: the platform account can hold other payments too.
      const sub = (inv as unknown as { subscription?: unknown }).subscription ?? inv.parent?.subscription_details?.subscription;
      // Nor what an agency's own customers pay for something in its shop.
      if (!sub || inv.amount_paid <= 0 || inv.parent?.subscription_details?.metadata?.squall === "shop") continue;
      const paidAt = inv.status_transitions?.paid_at ?? inv.created;
      out.push({ id: inv.id!, customerId: typeof inv.customer === "string" ? inv.customer : (inv.customer?.id ?? null), amountCents: inv.amount_paid, currency: inv.currency, paidAt: new Date(paidAt * 1000),
        // Paid in part from a credit balance: the tax is taken off in the same proportion.
        beforeTaxCents: inv.total > 0 && inv.total_excluding_tax != null ? Math.round((inv.amount_paid * inv.total_excluding_tax) / inv.total) : inv.amount_paid,
        paymentRefs: (inv.payments?.data ?? []).flatMap((p) => refId(p.payment.payment_intent) ?? refId(p.payment.charge) ?? []),
      });
      if (out.length >= 5000) break;
    }
    return out;
  },
  async listMoneyBack(since) {
    const out: MoneyBack[] = [];
    const created = { gte: Math.floor(since.getTime() / 1000) };
    for await (const r of client().refunds.list({ created, limit: 100 })) {
      const ref = refId(r.payment_intent) ?? refId(r.charge);
      if (ref && (r.status === "succeeded" || r.status === "pending")) out.push({ paymentRef: ref, cents: r.amount });
      if (out.length >= 5000) break;
    }
    for await (const d of client().disputes.list({ created, limit: 100 })) {
      const ref = refId(d.payment_intent) ?? refId(d.charge);
      if (ref && d.status === "lost") out.push({ paymentRef: ref, cents: d.amount });
      if (out.length >= 5000) break;
    }
    return out;
  },
  async createPortal(customerId, returnUrl) {
    return (await client().billingPortal.sessions.create({ customer: customerId, return_url: returnUrl })).url;
  },
  async changePlan(subscriptionId, plan) {
    const sub = await client().subscriptions.retrieve(subscriptionId);
    const item = sub.items.data[0];
    const price = await priceId(plan);
    if (!item || item.price.id === price) return false;
    await client().subscriptions.update(subscriptionId, { items: [{ id: item.id, price }], proration_behavior: "create_prorations" });
    return true;
  },
  async changeCustomPlan(subscriptionId, plan) {
    const c = client();
    const sub = await c.subscriptions.retrieve(subscriptionId);
    // The plan line, not an extra-business line that may sit next to it.
    const item = sub.items.data.find((i) => i.price.id !== process.env.STRIPE_BILLING_EXTRA_PRICE_ID);
    if (!item) throw new Error("The subscription has no plan line");
    const product = await c.products.create({ name: plan.name, metadata: { squall: "client_plan" } });
    await c.subscriptions.update(subscriptionId, { items: [{ id: item.id, price_data: { currency: "cad", product: product.id, unit_amount: plan.cents, recurring: { interval: "month" } } }], proration_behavior: "none" });
  },
  async getSubscription(subscriptionId) {
    const sub = await client().subscriptions.retrieve(subscriptionId);
    const end = (sub as unknown as { current_period_end?: number }).current_period_end ?? sub.items?.data?.[0]?.current_period_end;
    return { cancelAtPeriodEnd: sub.cancel_at_period_end || Boolean(sub.cancel_at), periodEnd: end ? new Date(end * 1000) : null };
  },
  async setCancelAtPeriodEnd(subscriptionId, cancel) {
    await client().subscriptions.update(subscriptionId, cancel ? { cancel_at_period_end: true } : { cancel_at_period_end: false, cancel_at: "" });
  },
  async cancelNow(subscriptionId) {
    try {
      await client().subscriptions.cancel(subscriptionId);
    } catch (e) {
      // Already cancelled is fine.
      if ((e as { code?: string }).code !== "resource_missing" && !String((e as Error).message).includes("canceled")) throw e;
    }
  },
  async extraBusinessPrice() {
    const id = process.env.STRIPE_BILLING_EXTRA_PRICE_ID;
    if (!id || !process.env.STRIPE_SECRET_KEY) return null;
    const p = await client().prices.retrieve(id);
    return { amountCents: p.unit_amount ?? 0, currency: p.currency.toUpperCase(), interval: p.recurring?.interval ?? "month" };
  },
  async setExtraBusinesses(subscriptionId, quantity) {
    const price = process.env.STRIPE_BILLING_EXTRA_PRICE_ID;
    if (!price) return;
    const sub = await client().subscriptions.retrieve(subscriptionId);
    const item = sub.items.data.find((i) => i.price.id === price);
    if (item && quantity === 0) await client().subscriptionItems.del(item.id, { proration_behavior: "none" });
    else if (item) await client().subscriptionItems.update(item.id, { quantity, proration_behavior: "create_prorations" });
    else if (quantity > 0) await client().subscriptionItems.create({ subscription: subscriptionId, price, quantity, proration_behavior: "create_prorations" });
  },
  async parseWebhook(raw, signature) {
    if (!webhookSecret && !process.env.STRIPE_BILLING_WEBHOOK_SECRET) await billingReady();
    const secret = process.env.STRIPE_BILLING_WEBHOOK_SECRET ?? webhookSecret;
    if (!secret || !signature) throw new Error("Missing billing webhook secret or signature");
    const e = Stripe.webhooks.constructEvent(raw, signature, secret);
    const base = { eventId: e.id, type: e.type };
    if (e.type.startsWith("customer.subscription.")) {
      const sub = e.data.object as Stripe.Subscription;
      if (sub.metadata?.squall === "shop") return null;
      const periodEnd = (sub as unknown as { current_period_end?: number }).current_period_end ?? sub.items?.data?.[0]?.current_period_end;
      return {
        ...base,
        organizationId: sub.metadata?.organization_id ?? null,
        customerId: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
        subscriptionId: sub.id,
        status: e.type === "customer.subscription.deleted" ? "canceled" : sub.status,
        periodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
        trialEnd: sub.trial_end ? new Date(sub.trial_end * 1000) : null,
      };
    }
    if (e.type === "checkout.session.completed") {
      const s = e.data.object as Stripe.Checkout.Session;
      if (s.mode !== "subscription" || s.metadata?.squall === "shop") return null;
      return { ...base, organizationId: s.client_reference_id ?? s.metadata?.organization_id ?? null, customerId: typeof s.customer === "string" ? s.customer : (s.customer?.id ?? null), subscriptionId: typeof s.subscription === "string" ? s.subscription : (s.subscription?.id ?? null), status: null, periodEnd: null, trialEnd: null };
    }
    return null;
  },
};

let override: BillingProvider | null = null;
export const billingProvider = () => override ?? stripeBilling;
export function setBillingProviderForTests(p: BillingProvider | null) {
  override = p;
}

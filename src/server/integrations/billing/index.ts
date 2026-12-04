import "server-only";
import Stripe from "stripe";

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

/** The platform charging businesses for the CRM (Stripe Billing on the platform's own account). */
export interface BillingProvider {
  isConfigured(): boolean;
  ensureCustomer(org: { id: string; name: string; email: string | null; customerId: string | null }): Promise<string>;
  createCheckout(o: { customerId: string; organizationId: string; trialEnd: Date | null; successUrl: string; cancelUrl: string; extraBusinesses?: number }): Promise<string>;
  createPortal(customerId: string, returnUrl: string): Promise<string>;
  /** The secondary plan each extra business name adds, or null when the platform hasn't set one. */
  extraBusinessPrice(): Promise<{ amountCents: number; currency: string; interval: string } | null>;
  /** Sets how many extra businesses a live subscription carries (0 removes the line). */
  setExtraBusinesses(subscriptionId: string, quantity: number): Promise<void>;
  parseWebhook(raw: string, signature: string | null): SubscriptionUpdate | null;
}

const client = () => new Stripe(process.env.STRIPE_SECRET_KEY!);

export const stripeBilling: BillingProvider = {
  isConfigured: () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_BILLING_PRICE_ID && process.env.STRIPE_BILLING_WEBHOOK_SECRET),
  async ensureCustomer(org) {
    if (org.customerId) return org.customerId;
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
        { price: process.env.STRIPE_BILLING_PRICE_ID!, quantity: 1 },
        ...(o.extraBusinesses && process.env.STRIPE_BILLING_EXTRA_PRICE_ID ? [{ price: process.env.STRIPE_BILLING_EXTRA_PRICE_ID, quantity: o.extraBusinesses }] : []),
      ],
      subscription_data: { metadata: { organization_id: o.organizationId }, trial_end: trialEnd },
      metadata: { organization_id: o.organizationId },
      allow_promotion_codes: true,
      success_url: o.successUrl,
      cancel_url: o.cancelUrl,
    });
    if (!s.url) throw new Error("Stripe didn't return a checkout link");
    return s.url;
  },
  async createPortal(customerId, returnUrl) {
    return (await client().billingPortal.sessions.create({ customer: customerId, return_url: returnUrl })).url;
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
  parseWebhook(raw, signature) {
    const secret = process.env.STRIPE_BILLING_WEBHOOK_SECRET;
    if (!secret || !signature) throw new Error("Missing billing webhook secret or signature");
    const e = Stripe.webhooks.constructEvent(raw, signature, secret);
    const base = { eventId: e.id, type: e.type };
    if (e.type.startsWith("customer.subscription.")) {
      const sub = e.data.object as Stripe.Subscription;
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
      if (s.mode !== "subscription") return null;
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

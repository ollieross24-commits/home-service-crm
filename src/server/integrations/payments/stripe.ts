import "server-only";
import Stripe from "stripe";
import type { CheckoutRequest, OrderCheckoutRequest, PaymentProvider, ProviderEvent } from "./types";

function client() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe isn't connected");
  return new Stripe(key);
}

const on = (account: string | null) => (account ? { stripeAccount: account } : undefined);
/** Stripe gives a linked record as its id, or whole when expanded. */
const refId = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));
/** Marks what the shop started, so Squall's own subscriptions on the same Stripe account are never mixed up with it. */
export const SHOP_MARK = { squall: "shop" };
const missing = (e: unknown) => (e as { code?: string } | null)?.code === "resource_missing";

const md = (o: Stripe.Metadata | null | undefined, k: string) => (o && typeof o[k] === "string" ? (o[k] as string) : null);

export const stripeProvider: PaymentProvider = {
  name: "stripe",
  // Either webhook is enough to take card payments: the Connect one for businesses' own accounts,
  // the account one for payments straight into the platform's account.
  isConfigured: () => Boolean(process.env.STRIPE_SECRET_KEY && (process.env.STRIPE_WEBHOOK_SECRET || process.env.STRIPE_CONNECT_WEBHOOK_SECRET)),
  takesPlatformPayments: () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET),

  async createCheckout(req: CheckoutRequest) {
    const s = client();
    const metadata = { organization_id: req.organizationId, invoice_id: req.invoiceId, customer_id: req.customerId, tip_cents: String(req.tipCents) };
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
      { quantity: 1, price_data: { currency: req.currency.toLowerCase(), unit_amount: req.amountCents, product_data: { name: req.description } } },
    ];
    if (req.tipCents > 0) lineItems.push({ quantity: 1, price_data: { currency: req.currency.toLowerCase(), unit_amount: req.tipCents, product_data: { name: "Tip for the crew" } } });
    const session = await s.checkout.sessions.create({
      mode: "payment",
      line_items: lineItems,
      customer_email: req.customerEmail ?? undefined,
      customer_creation: req.saveCard ? "always" : "if_required",
      payment_intent_data: { metadata, setup_future_usage: req.saveCard ? "off_session" : undefined },
      metadata,
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    }, req.stripeAccount ? { stripeAccount: req.stripeAccount } : undefined);
    if (!session.url) throw new Error("Stripe didn't return a checkout link");
    return { url: session.url, ref: session.id };
  },

  async createGiftCheckout(req) {
    const s = client();
    const cur = req.currency.toLowerCase();
    const metadata = { organization_id: req.organizationId, gift_certificate_id: req.giftCertificateId, tip_cents: "0" };
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [{ quantity: 1, price_data: { currency: cur, unit_amount: req.valueCents, product_data: { name: req.description } } }];
    if (req.shippingCents > 0) lineItems.push({ quantity: 1, price_data: { currency: cur, unit_amount: req.shippingCents, product_data: { name: req.shippingDescription } } });
    const session = await s.checkout.sessions.create(
      {
        mode: "payment",
        line_items: lineItems,
        customer_email: req.buyerEmail,
        payment_intent_data: { metadata, receipt_email: req.buyerEmail },
        metadata,
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
      },
      req.stripeAccount ? { stripeAccount: req.stripeAccount } : undefined,
    );
    if (!session.url) throw new Error("Stripe didn't return a checkout link");
    return { url: session.url, ref: session.id };
  },

  async createOrderCheckout(req) {
    const metadata = { organization_id: req.organizationId, order_id: req.orderId, tip_cents: "0" };
    if (req.repeat) return subscribe(req, req.repeat, metadata);
    const session = await client().checkout.sessions.create(
      {
        mode: "payment",
        // Cards and phone wallets say right away whether they worked. A bank debit takes days, and the order can't wait that long.
        allowed_payment_method_types: ["card"],
        line_items: [{ quantity: 1, price_data: { currency: req.currency.toLowerCase(), unit_amount: req.amountCents, product_data: { name: req.description, description: req.details || undefined } } }],
        customer_email: req.buyerEmail,
        payment_intent_data: { metadata },
        metadata,
        expires_at: Math.floor(req.expiresAt.getTime() / 1000),
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
      },
      req.stripeAccount ? { stripeAccount: req.stripeAccount } : undefined,
    );
    if (!session.url) throw new Error("Stripe didn't return a checkout link");
    return { url: session.url, ref: session.id };
  },

  async cancelOrderCheckout(ref, stripeAccount) {
    await client().checkout.sessions.expire(ref, undefined, stripeAccount ? { stripeAccount } : undefined);
  },

  async readSubscription(ref, stripeAccount) {
    const s = client();
    const sub = await s.subscriptions.retrieve(ref, undefined, on(stripeAccount)).catch((e) => {
      if (missing(e)) return null;
      throw e;
    });
    if (!sub) return null;
    const [paid, open] = await Promise.all([
      s.invoices.list({ subscription: ref, status: "paid", limit: 100, expand: ["data.payments"] }, on(stripeAccount)),
      s.invoices.list({ subscription: ref, status: "open", limit: 1 }, on(stripeAccount)),
    ]);
    const end = sub.items.data[0]?.current_period_end;
    const over = sub.status === "canceled" || sub.status === "incomplete_expired";
    return {
      ref: sub.id,
      customerRef: refId(sub.customer),
      orderId: md(sub.metadata, "order_id"),
      status: over ? "ended" : ["past_due", "unpaid", "incomplete"].includes(sub.status) ? "late" : "active",
      stopping: !over && (sub.cancel_at_period_end || !!sub.cancel_at),
      periodEnd: end ? new Date(end * 1000) : null,
      endedAt: over ? new Date((sub.ended_at ?? sub.canceled_at ?? Date.now() / 1000) * 1000) : null,
      paid: paid.data
        .map((i) => ({ ref: i.id!, amountCents: i.amount_paid, currency: i.currency, paymentRef: (i.payments?.data ?? []).flatMap((p) => refId(p.payment.payment_intent) ?? [])[0] ?? null, at: new Date((i.status_transitions.paid_at ?? i.created) * 1000) }))
        .sort((a, b) => a.at.getTime() - b.at.getTime()),
      openRef: open.data[0]?.id ?? null,
    };
  },

  async stopSubscription(ref, how, stripeAccount) {
    const s = client();
    if (how !== "now") return void (await s.subscriptions.update(ref, how === "end" ? { cancel_at_period_end: true } : { cancel_at_period_end: false }, on(stripeAccount)));
    await s.subscriptions.cancel(ref, undefined, on(stripeAccount)).catch(async (e) => {
      // Already over is what was asked for.
      const now = await s.subscriptions.retrieve(ref, undefined, on(stripeAccount)).catch(() => null);
      if (!missing(e) && now?.status !== "canceled") throw e;
    });
  },

  async changeCardPage(customerRef, { back, done }, stripeAccount) {
    const s = client();
    const mine = { squall: "card" };
    const have = await s.billingPortal.configurations.list({ active: true, limit: 100 }, on(stripeAccount));
    const configuration = have.data.find((c) => c.metadata?.squall === mine.squall)?.id ?? (await s.billingPortal.configurations.create({ features: { payment_method_update: { enabled: true } }, metadata: mine }, on(stripeAccount))).id;
    const session = await s.billingPortal.sessions.create({ customer: customerRef, configuration, return_url: back, flow_data: { type: "payment_method_update", after_completion: { type: "redirect", redirect: { return_url: done } } } }, on(stripeAccount));
    return session.url;
  },

  async useNewCard(ref, stripeAccount) {
    const s = client();
    const sub = await s.subscriptions.retrieve(ref, undefined, on(stripeAccount));
    const customer = await s.customers.retrieve(refId(sub.customer)!, undefined, on(stripeAccount));
    const card = customer.deleted ? null : refId(customer.invoice_settings.default_payment_method);
    // The card from the first payment sits on the subscription itself and wins over the customer's new one until it's changed there too.
    if (!card || card === refId(sub.default_payment_method) || sub.status === "canceled") return false;
    await s.subscriptions.update(ref, { default_payment_method: card }, on(stripeAccount));
    const open = await s.invoices.list({ subscription: ref, status: "open", limit: 3 }, on(stripeAccount));
    // A new card can be declined too. Then the bill stays open, and that's what gets read next.
    for (const i of open.data) await s.invoices.pay(i.id!, { payment_method: card }, on(stripeAccount)).catch((e) => console.error("paying an open bill", (e as Error).message));
    return true;
  },

  async refund(paymentRef, amountCents, reason, stripeAccount) {
    const r = await client().refunds.create({ payment_intent: paymentRef, amount: amountCents, metadata: reason ? { reason } : undefined }, stripeAccount ? { stripeAccount } : undefined);
    return { ref: r.id, status: (r.status === "succeeded" ? "succeeded" : r.status === "failed" ? "failed" : r.status === "canceled" ? "canceled" : "pending") as "pending" };
  },

  async parseWebhook(rawBody, signature) {
    // Signature verification is the gate: nothing in the body is trusted before it passes.
    // The platform endpoint and the Connect endpoint (events from businesses' own accounts) have separate secrets;
    // either may be the only one set up.
    const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter((x): x is string => !!x);
    if (!secrets.length) throw new Error("Stripe webhook secret isn't configured");
    if (!signature) throw new Error("Missing Stripe-Signature header");
    let event: Stripe.Event | null = null;
    let lastError: unknown;
    for (const secret of secrets) {
      try {
        event = Stripe.webhooks.constructEvent(rawBody, signature, secret);
        break;
      } catch (e) {
        lastError = e;
      }
    }
    if (!event) throw lastError;
    return { eventId: event.id, type: event.type, payload: event, normalized: normalize(event), account: event.account ?? null };
  },
};

/** The first payment of something that's paid every month or year. Anything else in the order is only on the first bill. */
async function subscribe(req: OrderCheckoutRequest, repeat: NonNullable<OrderCheckoutRequest["repeat"]>, metadata: Record<string, string>) {
  const s = client();
  const currency = req.currency.toLowerCase();
  const line_items: Stripe.Checkout.SessionCreateParams.LineItem[] = [{ quantity: 1, price_data: { currency, unit_amount: repeat.cents, recurring: { interval: repeat.every }, product_data: { name: repeat.name, metadata: SHOP_MARK } } }];
  const rest = req.amountCents - repeat.cents;
  if (rest > 0) line_items.push({ quantity: 1, price_data: { currency, unit_amount: rest, product_data: { name: "The rest of your order", description: req.details || undefined, metadata: SHOP_MARK } } });
  // Stripe takes money off only through a coupon of its own. This one is for this order's first bill and nothing else.
  const off = rest < 0 ? await s.coupons.create({ amount_off: -rest, currency, duration: "once", max_redemptions: 1, name: "Your code", metadata: SHOP_MARK }, on(req.stripeAccount)) : null;
  const session = await s.checkout.sessions.create(
    {
      mode: "subscription",
      allowed_payment_method_types: ["card"],
      line_items,
      ...(off ? { discounts: [{ coupon: off.id }] } : {}),
      customer_email: req.buyerEmail,
      // Without the business's id: that would read as Squall's own bill to the business.
      subscription_data: { description: req.description, metadata: { ...SHOP_MARK, order_id: req.orderId } },
      metadata: { ...metadata, ...SHOP_MARK },
      expires_at: Math.floor(req.expiresAt.getTime() / 1000),
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    },
    on(req.stripeAccount),
  );
  if (!session.url) throw new Error("Stripe didn't return a checkout link");
  return { url: session.url, ref: session.id };
}

function normalize(event: Stripe.Event): ProviderEvent {
  const at = new Date(event.created * 1000);
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object as Stripe.Checkout.Session;
      const subscriptionRef = s.mode === "subscription" && md(s.metadata, "order_id") ? refId(s.subscription) : null;
      // A subscription whose first payment was free has nothing to pay yet.
      if (s.payment_status !== "paid" && !(subscriptionRef && s.payment_status === "no_payment_required")) return { kind: "ignored", eventId: event.id, type: event.type };
      const tip = Number(md(s.metadata, "tip_cents") ?? 0);
      const pi = typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? s.id);
      return {
        kind: "payment.succeeded",
        eventId: event.id,
        organizationId: md(s.metadata, "organization_id"),
        invoiceId: md(s.metadata, "invoice_id"),
        giftCertificateId: md(s.metadata, "gift_certificate_id"),
        orderId: md(s.metadata, "order_id"),
        subscriptionRef,
        checkoutRef: s.id,
        paymentRef: pi,
        amountCents: (s.amount_total ?? 0) - tip,
        currency: s.currency ?? null,
        tipCents: tip,
        feeCents: null,
        at,
        providerCustomerId: typeof s.customer === "string" ? s.customer : (s.customer?.id ?? null),
      };
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const d = (event.data.object as Stripe.Invoice).parent?.subscription_details;
      const ref = refId(d?.subscription);
      return ref && md(d?.metadata, "squall") === SHOP_MARK.squall ? { kind: "subscription.changed", eventId: event.id, subscriptionRef: ref } : { kind: "ignored", eventId: event.id, type: event.type };
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const s = event.data.object as Stripe.Subscription;
      return md(s.metadata, "squall") === SHOP_MARK.squall ? { kind: "subscription.changed", eventId: event.id, subscriptionRef: s.id } : { kind: "ignored", eventId: event.id, type: event.type };
    }
    case "checkout.session.async_payment_failed": {
      const s = event.data.object as Stripe.Checkout.Session;
      const pi = typeof s.payment_intent === "string" ? s.payment_intent : s.id;
      return { kind: "payment.failed", eventId: event.id, organizationId: md(s.metadata, "organization_id"), invoiceId: md(s.metadata, "invoice_id"), checkoutRef: s.id, paymentRef: pi, amountCents: s.amount_total ?? 0, reason: "The bank declined the payment", at };
    }
    case "payment_intent.payment_failed": {
      const pi = event.data.object as Stripe.PaymentIntent;
      return {
        kind: "payment.failed",
        eventId: event.id,
        organizationId: md(pi.metadata, "organization_id"),
        invoiceId: md(pi.metadata, "invoice_id"),
        checkoutRef: null,
        paymentRef: pi.id,
        amountCents: pi.amount,
        reason: pi.last_payment_error?.message ?? "Payment failed",
        at,
      };
    }
    case "refund.created":
    case "refund.updated": {
      const r = event.data.object as Stripe.Refund;
      const pi = typeof r.payment_intent === "string" ? r.payment_intent : (r.payment_intent?.id ?? "");
      const status = r.status === "succeeded" ? "succeeded" : r.status === "failed" ? "failed" : r.status === "canceled" ? "canceled" : "pending";
      return { kind: "refund.updated", eventId: event.id, paymentRef: pi, refundRef: r.id, amountCents: r.amount, status, at };
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      const d = event.data.object as Stripe.Dispute;
      const pi = typeof d.payment_intent === "string" ? d.payment_intent : (d.payment_intent?.id ?? "");
      return {
        kind: "dispute.updated",
        eventId: event.id,
        paymentRef: pi,
        disputeRef: d.id,
        amountCents: d.amount,
        status: d.status,
        reason: d.reason ?? null,
        evidenceDueBy: d.evidence_details?.due_by ? new Date(d.evidence_details.due_by * 1000) : null,
        closed: event.type === "charge.dispute.closed",
        at,
      };
    }
    case "charge.succeeded": {
      // In-person card sales (Stripe Terminal readers on vending machines). Online invoice payments are handled above.
      const c = event.data.object as Stripe.Charge;
      const d = c.payment_method_details;
      const present = d?.card_present ?? d?.interac_present ?? null;
      if (!present || c.status !== "succeeded" || !c.paid) return { kind: "ignored", eventId: event.id, type: event.type };
      return {
        kind: "terminal.sale",
        eventId: event.id,
        chargeRef: c.id,
        readerId: ("reader" in present ? present.reader : null) ?? null,
        machineCode: md(c.metadata, "machine") ?? md(c.metadata, "machine_code"),
        amountCents: c.amount_captured || c.amount,
        at: new Date(c.created * 1000),
      };
    }
    case "account.updated": {
      const a = event.data.object as Stripe.Account;
      return { kind: "account.updated", eventId: event.id, accountId: a.id, chargesEnabled: !!a.charges_enabled, detailsSubmitted: !!a.details_submitted };
    }
    default:
      return { kind: "ignored", eventId: event.id, type: event.type };
  }
}

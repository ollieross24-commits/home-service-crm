import "server-only";
import Stripe from "stripe";
import type { CheckoutRequest, PaymentProvider, ProviderEvent } from "./types";

function client() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe isn't connected");
  return new Stripe(key);
}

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

function normalize(event: Stripe.Event): ProviderEvent {
  const at = new Date(event.created * 1000);
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.payment_status !== "paid") return { kind: "ignored", eventId: event.id, type: event.type };
      const tip = Number(md(s.metadata, "tip_cents") ?? 0);
      const pi = typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? s.id);
      return {
        kind: "payment.succeeded",
        eventId: event.id,
        organizationId: md(s.metadata, "organization_id"),
        invoiceId: md(s.metadata, "invoice_id"),
        giftCertificateId: md(s.metadata, "gift_certificate_id"),
        orderId: md(s.metadata, "order_id"),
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

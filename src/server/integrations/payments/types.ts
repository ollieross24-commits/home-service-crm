export type CheckoutRequest = {
  organizationId: string;
  invoiceId: string;
  invoiceNumber: number;
  customerId: string;
  customerEmail: string | null;
  amountCents: number;
  tipCents: number;
  currency: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  /** Ask the customer's permission to save the card for future visits. */
  saveCard: boolean;
  /** The business's connected Stripe account; null = charge on the platform's own account. */
  stripeAccount: string | null;
};

/** A one-off sale of a gift certificate, with an optional shipping charge. Paid the same way as an invoice, but not tied to one. */
export type GiftCheckoutRequest = {
  organizationId: string;
  giftCertificateId: string;
  buyerEmail: string;
  valueCents: number;
  shippingCents: number;
  currency: string;
  description: string;
  shippingDescription: string;
  successUrl: string;
  cancelUrl: string;
  stripeAccount: string | null;
};

/** An order from the agency's shop or a landing page. One line for the whole order, so what's charged is exactly what was shown. */
export type OrderCheckoutRequest = {
  organizationId: string;
  orderId: string;
  buyerEmail: string;
  amountCents: number;
  currency: string;
  description: string;
  details: string;
  successUrl: string;
  cancelUrl: string;
  /** After this nobody can pay it any more. */
  expiresAt: Date;
  /** Part of it is charged again every month or year. `cents` is that part with its tax; `amountCents` stays what's paid today. */
  repeat?: { every: "month" | "year"; cents: number; name: string } | null;
  stripeAccount: string | null;
};

/** What Stripe says about something somebody pays for every month or year. */
export type SubscriptionState = {
  ref: string;
  customerRef: string | null;
  /** The order it was started from. */
  orderId: string | null;
  /** late: the last payment didn't go through and Stripe is still trying. */
  status: "active" | "late" | "ended";
  /** It ends when the time that's paid for runs out. */
  stopping: boolean;
  periodEnd: Date | null;
  endedAt: Date | null;
  /** Every bill that was paid, oldest first. The first can be zero, when a code took everything off. */
  paid: { ref: string; amountCents: number; currency: string; paymentRef: string | null; at: Date }[];
  /** The bill that's still open. */
  openRef: string | null;
};

export type CheckoutSession = { url: string; ref: string };

export type ProviderEvent =
  | { kind: "payment.succeeded"; eventId: string; organizationId: string | null; invoiceId: string | null; checkoutRef: string | null; paymentRef: string; amountCents: number; tipCents: number; feeCents: number | null; at: Date; card?: { brand: string; last4: string; expMonth: number; expYear: number } | null; providerCustomerId?: string | null; paymentMethodId?: string | null; giftCertificateId?: string | null; orderId?: string | null; /** Set when the order also started a subscription. */ subscriptionRef?: string | null; currency?: string | null }
  | { kind: "payment.failed"; eventId: string; organizationId: string | null; invoiceId: string | null; checkoutRef: string | null; paymentRef: string; amountCents: number; reason: string; at: Date }
  | { kind: "refund.updated"; eventId: string; paymentRef: string; refundRef: string; amountCents: number; status: "pending" | "succeeded" | "failed" | "canceled"; at: Date }
  | { kind: "dispute.updated"; eventId: string; paymentRef: string; disputeRef: string; amountCents: number; status: string; reason: string | null; evidenceDueBy: Date | null; closed: boolean; at: Date }
  | { kind: "terminal.sale"; eventId: string; chargeRef: string; readerId: string | null; machineCode: string | null; amountCents: number; at: Date }
  | { kind: "account.updated"; eventId: string; accountId: string; chargesEnabled: boolean; detailsSubmitted: boolean }
  /** Something changed on a subscription from the shop. What exactly is always asked from Stripe. */
  | { kind: "subscription.changed"; eventId: string; subscriptionRef: string }
  | { kind: "ignored"; eventId: string; type: string };

export interface PaymentProvider {
  readonly name: "stripe";
  isConfigured(): boolean;
  /** Whether payments straight into the platform's own account would be heard about (only the platform owner's business uses this). */
  takesPlatformPayments?(): boolean;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  createGiftCheckout?(req: GiftCheckoutRequest): Promise<CheckoutSession>;
  createOrderCheckout?(req: OrderCheckoutRequest): Promise<CheckoutSession>;
  /** Closes a checkout so it can't be paid any more. Throws when it was already paid. */
  cancelOrderCheckout?(ref: string, stripeAccount: string | null): Promise<void>;
  /** Null when this Stripe account never had it. One that ended is still there. */
  readSubscription?(ref: string, stripeAccount: string | null): Promise<SubscriptionState | null>;
  /** end: no more payments, and it runs out by itself. now: over right away. keep: it goes on after all. */
  stopSubscription?(ref: string, how: "end" | "now" | "keep", stripeAccount: string | null): Promise<void>;
  /** Stripe's own page for typing in another card, and nothing else. */
  changeCardPage?(customerRef: string, o: { back: string; done: string }, stripeAccount: string | null): Promise<string>;
  /** Uses the card they added last, and pays what's still open with it. True when there was a new card. */
  useNewCard?(ref: string, stripeAccount: string | null): Promise<boolean>;
  refund(paymentRef: string, amountCents: number, reason?: string, stripeAccount?: string | null): Promise<{ ref: string; status: "pending" | "succeeded" | "failed" | "canceled" }>;
  /** Verifies the signature and normalizes the event. Throws on a bad signature. */
  /** `account` is set for events from a connected (business) account. */
  parseWebhook(rawBody: string, signature: string | null): Promise<{ eventId: string; type: string; payload: unknown; normalized: ProviderEvent; account: string | null }>;
}

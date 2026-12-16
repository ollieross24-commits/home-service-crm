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

export type CheckoutSession = { url: string; ref: string };

export type ProviderEvent =
  | { kind: "payment.succeeded"; eventId: string; organizationId: string | null; invoiceId: string | null; checkoutRef: string | null; paymentRef: string; amountCents: number; tipCents: number; feeCents: number | null; at: Date; card?: { brand: string; last4: string; expMonth: number; expYear: number } | null; providerCustomerId?: string | null; paymentMethodId?: string | null; giftCertificateId?: string | null; currency?: string | null }
  | { kind: "payment.failed"; eventId: string; organizationId: string | null; invoiceId: string | null; checkoutRef: string | null; paymentRef: string; amountCents: number; reason: string; at: Date }
  | { kind: "refund.updated"; eventId: string; paymentRef: string; refundRef: string; amountCents: number; status: "pending" | "succeeded" | "failed" | "canceled"; at: Date }
  | { kind: "dispute.updated"; eventId: string; paymentRef: string; disputeRef: string; amountCents: number; status: string; reason: string | null; evidenceDueBy: Date | null; closed: boolean; at: Date }
  | { kind: "terminal.sale"; eventId: string; chargeRef: string; readerId: string | null; machineCode: string | null; amountCents: number; at: Date }
  | { kind: "account.updated"; eventId: string; accountId: string; chargesEnabled: boolean; detailsSubmitted: boolean }
  | { kind: "ignored"; eventId: string; type: string };

export interface PaymentProvider {
  readonly name: "stripe";
  isConfigured(): boolean;
  /** Whether payments straight into the platform's own account would be heard about (only the platform owner's business uses this). */
  takesPlatformPayments?(): boolean;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  createGiftCheckout?(req: GiftCheckoutRequest): Promise<CheckoutSession>;
  refund(paymentRef: string, amountCents: number, reason?: string, stripeAccount?: string | null): Promise<{ ref: string; status: "pending" | "succeeded" | "failed" | "canceled" }>;
  /** Verifies the signature and normalizes the event. Throws on a bad signature. */
  /** `account` is set for events from a connected (business) account. */
  parseWebhook(rawBody: string, signature: string | null): Promise<{ eventId: string; type: string; payload: unknown; normalized: ProviderEvent; account: string | null }>;
}

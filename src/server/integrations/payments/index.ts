import "server-only";
import type { PaymentProvider } from "./types";
import { stripeProvider } from "./stripe";

let override: PaymentProvider | null = null;

/** The active card-payment provider. Tests may install a stand-in that never touches the network. */
export function paymentProvider(): PaymentProvider {
  return override ?? stripeProvider;
}

export function setPaymentProviderForTests(p: PaymentProvider | null) {
  override = p;
}

export function paymentsStatus() {
  const p = paymentProvider();
  return { provider: p.name, connected: p.isConfigured(), mode: process.env.STRIPE_SECRET_KEY?.startsWith("sk_live") ? "live" : process.env.STRIPE_SECRET_KEY ? "test" : null };
}

export type { PaymentProvider, ProviderEvent, CheckoutRequest, GiftCheckoutRequest, OrderCheckoutRequest, SubscriptionState } from "./types";

import "server-only";
import Stripe from "stripe";

/** Stripe Connect: each business links its own Stripe account so its customers' payments go straight to it. */
export interface ConnectProvider {
  isConfigured(): boolean;
  createAccount(o: { organizationId: string; email: string | null; businessName: string; country: string }): Promise<string>;
  onboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<string>;
  dashboardLink(accountId: string): Promise<string | null>;
  getAccount(accountId: string): Promise<{ chargesEnabled: boolean; detailsSubmitted: boolean }>;
}

const client = () => new Stripe(process.env.STRIPE_SECRET_KEY!);

export const stripeConnect: ConnectProvider = {
  isConfigured: () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_CONNECT_WEBHOOK_SECRET),
  async createAccount(o) {
    // Accounts v2 (Stripe refuses v1 for new Connect platforms). The business owns the account, uses the full Stripe
    // Dashboard and pays its own fees; Stripe collects its details and covers losses.
    const a = await client().v2.core.accounts.create({
      display_name: o.businessName,
      contact_email: o.email ?? undefined,
      identity: { country: o.country.toUpperCase() },
      dashboard: "full",
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      defaults: { currency: o.country === "US" ? "usd" : "cad", responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
      metadata: { organization_id: o.organizationId },
    });
    return a.id;
  },
  async onboardingLink(accountId, returnUrl, refreshUrl) {
    const link = await client().v2.core.accountLinks.create({
      account: accountId,
      use_case: { type: "account_onboarding", account_onboarding: { return_url: returnUrl, refresh_url: refreshUrl } },
    });
    return link.url;
  },
  async dashboardLink() {
    return "https://dashboard.stripe.com/";
  },
  async getAccount(accountId) {
    const a = await client().accounts.retrieve(accountId);
    return { chargesEnabled: !!a.charges_enabled, detailsSubmitted: !!a.details_submitted };
  },
};

let override: ConnectProvider | null = null;
export const connectProvider = () => override ?? stripeConnect;
export function setConnectProviderForTests(p: ConnectProvider | null) {
  override = p;
}

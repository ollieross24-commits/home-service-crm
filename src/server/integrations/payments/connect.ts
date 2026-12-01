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
    // A standard-style account: the business owns it, sees its own Stripe dashboard and pays its own fees.
    const a = await client().accounts.create({
      country: o.country,
      email: o.email ?? undefined,
      business_profile: { name: o.businessName },
      controller: { stripe_dashboard: { type: "full" }, fees: { payer: "account" }, losses: { payments: "stripe" }, requirement_collection: "stripe" },
      metadata: { organization_id: o.organizationId },
    });
    return a.id;
  },
  async onboardingLink(accountId, returnUrl, refreshUrl) {
    return (await client().accountLinks.create({ account: accountId, type: "account_onboarding", return_url: returnUrl, refresh_url: refreshUrl })).url;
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

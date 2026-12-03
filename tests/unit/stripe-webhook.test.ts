import { afterEach, describe, expect, it } from "vitest";
import Stripe from "stripe";
import { stripeProvider } from "@/server/integrations/payments/stripe";

const body = JSON.stringify({ id: "evt_1", object: "event", type: "account.updated", created: 1, account: "acct_1", data: { object: { id: "acct_1", charges_enabled: true, details_submitted: true } } });
const signed = (secret: string) => Stripe.webhooks.generateTestHeaderString({ payload: body, secret });
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("Stripe webhooks with one or both secrets", () => {
  it("works with only the connected-accounts secret set", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    delete process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect";
    expect(stripeProvider.isConfigured()).toBe(true);
    expect(stripeProvider.takesPlatformPayments?.()).toBe(false);
    const r = await stripeProvider.parseWebhook(body, signed("whsec_connect"));
    expect(r.normalized).toMatchObject({ kind: "account.updated", accountId: "acct_1", chargesEnabled: true });
  });

  it("accepts either secret when both are set, and rejects anything else", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_platform";
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect";
    expect(stripeProvider.takesPlatformPayments?.()).toBe(true);
    await expect(stripeProvider.parseWebhook(body, signed("whsec_platform"))).resolves.toMatchObject({ eventId: "evt_1" });
    await expect(stripeProvider.parseWebhook(body, signed("whsec_connect"))).resolves.toMatchObject({ eventId: "evt_1" });
    await expect(stripeProvider.parseWebhook(body, signed("whsec_wrong"))).rejects.toThrow();
  });
});

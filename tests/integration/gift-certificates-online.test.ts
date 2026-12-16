import { afterEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { giftCertificates, organizations, outboundEmails } from "@/server/db/schema";
import { handleProviderEvent } from "@/server/domain/payments";
import { trialBalance } from "@/server/domain/accounting";
import { getGiftCertificate, listGiftCertificates, redeemGiftCertificate, saveGiftSettings } from "@/server/domain/gift-certificates";
import { getGiftShop, startGiftPurchase, getGiftByToken } from "@/server/domain/gift-certificates/online";
import { setPaymentProviderForTests, type GiftCheckoutRequest, type PaymentProvider } from "@/server/integrations/payments";
import { createOrgWithOwner } from "../support/factories";

const seen: GiftCheckoutRequest[] = [];
const fake: PaymentProvider = {
  name: "stripe",
  isConfigured: () => true,
  createCheckout: async () => {
    throw new Error("not used");
  },
  createGiftCheckout: async (req) => {
    seen.push(req);
    return { url: `https://checkout.test/${req.giftCertificateId}`, ref: `cs_${req.giftCertificateId.slice(0, 8)}` };
  },
  refund: async () => ({ ref: "re_x", status: "pending" }),
  parseWebhook: async () => {
    throw new Error("not used");
  },
};

async function shop(opts: { enabled?: boolean; shipping?: boolean } = {}) {
  const o = await createOrgWithOwner("Ross' Washes");
  await systemDb().update(organizations).set({ billingStatus: "exempt" }).where(eq(organizations.id, o.actor.organizationId));
  const r = await saveGiftSettings(o.actor, { online: { enabled: opts.enabled ?? true, amounts: [50, 100], allowCustom: true, minDollars: 20, maxDollars: 500, shippingEnabled: opts.shipping ?? true, shippingDollars: 3 } });
  if (!r.ok) throw new Error(r.error.message);
  const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, o.actor.organizationId));
  return { ...o, slug: org.slug };
}

const buyer = { buyerName: "Bea Buyer", buyerEmail: "bea@example.com", toName: "Sam", message: "Enjoy!", amount: "100" };
const paid = (giftCertificateId: string, id = "evt_g1", pi = "pi_g1", amountCents = 10000, extra: { currency?: string | null; checkoutRef?: string } = {}) => ({ kind: "payment.succeeded" as const, eventId: id, organizationId: null, invoiceId: null, giftCertificateId, checkoutRef: extra.checkoutRef ?? `cs_${giftCertificateId.slice(0, 8)}`, paymentRef: pi, amountCents, currency: extra.currency, tipCents: 0, feeCents: null, at: new Date() });
const refunded = (paymentRef: string, refundRef: string, amountCents: number, status: "pending" | "succeeded" | "failed" | "canceled" = "succeeded") => ({ kind: "refund.updated" as const, eventId: `evt_${refundRef}_${status}_${amountCents}`, paymentRef, refundRef, amountCents, status, at: new Date() });
const disputed = (paymentRef: string, disputeRef: string, status: string, closed = false) => ({ kind: "dispute.updated" as const, eventId: `evt_${disputeRef}_${status}`, paymentRef, disputeRef, amountCents: 10000, status, reason: "fraudulent", evidenceDueBy: null, closed, at: new Date() });

describe("gift certificates bought online", () => {
  afterEach(() => {
    setPaymentProviderForTests(null);
    seen.length = 0;
  });

  it("a purchase waits for Stripe, then becomes a usable, booked certificate, once", async () => {
    setPaymentProviderForTests(fake);
    const { actor, slug } = await shop();
    const out = await startGiftPurchase(slug, { ...buyer, recipientEmail: "sam@example.com", delivery: "shipped", ship: { name: "Sam", line1: "1 Main St", line2: "", city: "Summerside", province: "PE", postalCode: "C1N 1A1", country: "" } }, { ip: "1.1.1.1" });
    expect(out.url).toContain("checkout.test");
    expect(seen[0].valueCents).toBe(10000);
    expect(seen[0].shippingCents).toBe(300);

    // not on the list, not usable, no books yet
    const [row] = await systemDb().select().from(giftCertificates).where(eq(giftCertificates.organizationId, actor.organizationId));
    expect(row.status).toBe("pending_payment");
    expect((await listGiftCertificates(actor)).rows).toHaveLength(0);
    const early = await redeemGiftCertificate(actor, { code: row.code, invoiceId: crypto.randomUUID() });
    expect(early.ok).toBe(false);

    expect(await handleProviderEvent("stripe", "evt_g1", "checkout.session.completed", {}, paid(row.id, "evt_g1", "pi_g1", 10300))).toBe("processed");
    // same payment again under another event id changes nothing
    await handleProviderEvent("stripe", "evt_g2", "checkout.session.completed", {}, paid(row.id, "evt_g2", "pi_g1", 10300));

    const g = await getGiftCertificate(actor, row.id);
    expect(g.cert.status).toBe("active");
    expect(g.cert.valueCents).toBe(10000);
    expect(g.cert.paidAt).toBeTruthy();
    expect((await listGiftCertificates(actor)).stats).toMatchObject({ outstandingCents: 10000, toShip: 1 });

    const tb = await trialBalance(actor);
    expect(tb.balanced).toBe(true);
    expect(tb.debitCents).toBe(10300); // Stripe balance up by the value plus shipping; owed 100.00, shipping 3.00 is revenue

    const mails = await systemDb().select().from(outboundEmails).where(and(eq(outboundEmails.organizationId, actor.organizationId), eq(outboundEmails.entityId, row.id)));
    expect(mails.map((m) => m.category).sort()).toEqual(["gift_certificate.gift", "gift_certificate.receipt"]);
    expect(mails.find((m) => m.category === "gift_certificate.receipt")?.toAddress).toBe("bea@example.com");
    expect(mails.find((m) => m.category === "gift_certificate.receipt")?.html).toContain(row.code);

    const pub = await getGiftByToken(row.token);
    expect(pub?.cert.id).toBe(row.id);
  });

  it("refuses amounts that aren't offered, shipping when it's off, and closed shops", async () => {
    setPaymentProviderForTests(fake);
    const { slug } = await shop({ shipping: false });
    await expect(startGiftPurchase(slug, { ...buyer, amount: "5" }, { ip: "2.2.2.2" })).rejects.toThrow();
    await expect(startGiftPurchase(slug, { ...buyer, amount: "900" }, { ip: "2.2.2.2" })).rejects.toThrow();
    await expect(startGiftPurchase(slug, { ...buyer, delivery: "shipped", ship: { name: "A", line1: "1", line2: "", city: "C", province: "P", postalCode: "1", country: "" } }, { ip: "2.2.2.2" })).rejects.toThrow();
    const closed = await shop({ enabled: false });
    await expect(startGiftPurchase(closed.slug, buyer, { ip: "2.2.2.2" })).rejects.toThrow();
    expect((await getGiftShop(closed.slug))?.open).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it("a confirmation from the wrong Stripe account does nothing", async () => {
    setPaymentProviderForTests(fake);
    const { actor, slug } = await shop();
    await startGiftPurchase(slug, buyer, { ip: "3.3.3.3" });
    const [row] = await systemDb().select().from(giftCertificates).where(eq(giftCertificates.organizationId, actor.organizationId));
    await handleProviderEvent("stripe", "evt_x", "checkout.session.completed", {}, paid(row.id, "evt_x"), "acct_someone_else");
    const [after] = await systemDb().select().from(giftCertificates).where(eq(giftCertificates.id, row.id));
    expect(after.status).toBe("pending_payment");
  });

  it("a failed checkout leaves nothing behind", async () => {
    setPaymentProviderForTests({ ...fake, createGiftCheckout: async () => { throw new Error("stripe down"); } });
    const { actor, slug } = await shop();
    await expect(startGiftPurchase(slug, buyer, { ip: "4.4.4.4" })).rejects.toThrow("stripe down");
    const rows = await systemDb().select().from(giftCertificates).where(eq(giftCertificates.organizationId, actor.organizationId));
    expect(rows).toHaveLength(0);
  });
});

describe("gift certificate sales can't be cheated", () => {
  afterEach(() => {
    setPaymentProviderForTests(null);
    seen.length = 0;
  });

  async function pending(ip: string, opts: { shipped?: boolean } = {}) {
    setPaymentProviderForTests(fake);
    const s = await shop();
    await startGiftPurchase(s.slug, opts.shipped ? { ...buyer, delivery: "shipped", ship: { name: "Sam", line1: "1 Main St", line2: "", city: "Summerside", province: "PE", postalCode: "C1N 1A1", country: "" } } : buyer, { ip });
    const [row] = await systemDb().select().from(giftCertificates).where(eq(giftCertificates.organizationId, s.actor.organizationId));
    const status = async () => (await systemDb().select().from(giftCertificates).where(eq(giftCertificates.id, row.id)))[0];
    const send = (ev: Parameters<typeof handleProviderEvent>[4]) => handleProviderEvent("stripe", (ev as { eventId: string }).eventId, "x", {}, ev);
    return { ...s, row, status, send };
  }

  it("an underpaid, wrong-currency or wrong-checkout confirmation never activates it", async () => {
    const { actor, row, status, send } = await pending("5.5.5.5");
    await send(paid(row.id, "evt_low", "pi_low", 9999));
    await send(paid(row.id, "evt_cur", "pi_cur", 10000, { currency: "usd" }));
    await send(paid(row.id, "evt_cs", "pi_cs", 10000, { checkoutRef: "cs_somebody_elses" }));
    expect((await status()).status).toBe("pending_payment");
    expect((await status()).paymentRef).toBeNull();
    expect((await trialBalance(actor)).debitCents).toBe(0);
    const early = await redeemGiftCertificate(actor, { code: row.code, invoiceId: crypto.randomUUID() });
    expect(early.ok).toBe(false);
    // the full price, in the shop's currency, from its own checkout, does
    await send(paid(row.id, "evt_ok", "pi_ok", 10000, { currency: "cad" }));
    expect((await status()).status).toBe("active");
  });

  it("a full refund in Stripe takes the certificate out of use, once, and the books balance", async () => {
    const { actor, row, status, send } = await pending("6.6.6.6", { shipped: true });
    await send(paid(row.id, "evt_a", "pi_a", 10300));
    await send(refunded("pi_a", "re_1", 10300, "pending"));
    expect((await status()).status).toBe("active");
    await send(refunded("pi_a", "re_1", 10300));
    await send({ ...refunded("pi_a", "re_1", 10300), eventId: "evt_dup" });
    const after = await status();
    expect(after.status).toBe("void");
    expect(after.valueCents).toBe(0);
    const tb = await trialBalance(actor);
    expect(tb.balanced).toBe(true);
    const use = await redeemGiftCertificate(actor, { code: row.code, invoiceId: crypto.randomUUID() });
    expect(use.ok).toBe(false);
  });

  it("a partial refund takes only that much off, and shipping is refunded first", async () => {
    const { row, status, send } = await pending("7.7.7.7", { shipped: true });
    await send(paid(row.id, "evt_b", "pi_b", 10300));
    await send(refunded("pi_b", "re_ship", 300));
    expect(await status()).toMatchObject({ status: "active", valueCents: 10000 });
    await send(refunded("pi_b", "re_part", 2500));
    expect(await status()).toMatchObject({ status: "active", valueCents: 7500 });
  });

  it("a dispute takes the certificate out of use, and winning it puts the value back", async () => {
    const { actor, row, status, send } = await pending("8.8.8.8");
    await send(paid(row.id, "evt_c", "pi_c", 10000));
    await send(disputed("pi_c", "dp_1", "warning_needs_response"));
    expect((await status()).status).toBe("active"); // an inquiry doesn't pull funds
    await send(disputed("pi_c", "dp_1", "needs_response"));
    expect(await status()).toMatchObject({ status: "void", valueCents: 0 });
    await send(disputed("pi_c", "dp_1", "won", true));
    expect(await status()).toMatchObject({ status: "active", valueCents: 10000 });
    expect((await trialBalance(actor)).balanced).toBe(true);
  });

  it("a refund reported by a different Stripe account is ignored", async () => {
    const { row, status, send } = await pending("9.9.9.9");
    await send(paid(row.id, "evt_d", "pi_d", 10000));
    await handleProviderEvent("stripe", "evt_other", "x", {}, refunded("pi_d", "re_other", 10000), "acct_someone_else");
    expect((await status()).status).toBe("active");
  });
});

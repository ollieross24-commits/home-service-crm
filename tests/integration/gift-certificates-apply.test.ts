import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { messages, organizations, outboundEmails } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob, transitionJobStatus } from "@/server/domain/jobs";
import { createInvoiceFromJob, getInvoice, issueInvoice } from "@/server/domain/invoices";
import { saveNumber } from "@/server/domain/inbox";
import { customerHubLink, getCustomerHub } from "@/server/domain/customers/hub";
import { setGiftSignature, createGiftCertificate, updateGiftCertificate, voidGiftCertificate, previewGiftCode, redeemGiftCertificate, getGiftCertificate, saveGiftSettings } from "@/server/domain/gift-certificates";
import { notifyGiftApplied } from "@/server/domain/gift-certificates/notify";
import { certificateView, giftQrTarget, renderCertificatePdf } from "@/server/domain/gift-certificates/view";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { businessSlot, createOrgWithOwner } from "../support/factories";

let sent: string[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (sent.push(`${i.to}|${i.body}`), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
beforeEach(() => {
  sent = [];
  setSmsProviderForTests(fake);
});
afterEach(() => setSmsProviderForTests(null));

async function setup(price = 20000) {
  const o = await createOrgWithOwner("Ross' Washes");
  await saveNumber.orThrow(o.actor, { phone: `902${Math.floor(1000000 + Math.random() * 8999999)}` });
  const c = await createCustomer(o.actor, { firstName: "Pat", lastName: "Payer", email: "pat@example.com", phone: "9025550142", address: { line1: "1 Main" } });
  if (!c.ok) throw new Error(c.error.message);
  const j = await createJob(o.actor, { customerId: c.data.id, items: [{ name: "Windows", quantity: 1, unitPriceCents: price, taxRateBps: 0 }], startsAt: businessSlot().toISOString() });
  if (!j.ok) throw new Error(j.error.message);
  await transitionJobStatus(o.actor, { id: j.data.id, to: "started" });
  await transitionJobStatus(o.actor, { id: j.data.id, to: "completed" });
  const inv = await createInvoiceFromJob(o.actor, { jobId: j.data.id });
  if (!inv.ok) throw new Error(inv.error.message);
  await issueInvoice(o.actor, { id: inv.data.id });
  return { ...o, invoiceId: inv.data.id };
}
const mailsFor = (orgId: string, category: string) => systemDb().select().from(outboundEmails).where(and(eq(outboundEmails.organizationId, orgId), eq(outboundEmails.category, category)));

describe("using a gift certificate as a code on an invoice", () => {
  it("previews the most that can go on the bill, and applies only the part chosen", async () => {
    const { actor, invoiceId } = await setup(20000);
    const g = await createGiftCertificate(actor, { value: "300" });
    if (!g.ok) throw new Error();
    const p = await previewGiftCode(actor, { code: g.data.code.toLowerCase(), invoiceId });
    expect(p).toMatchObject({ found: true, remainingCents: 30000, invoiceBalanceCents: 20000, maxCents: 20000, reason: null });
    expect(await previewGiftCode(actor, { code: "ZZ-AAAA-BBBB", invoiceId })).toMatchObject({ found: false });

    const r = await redeemGiftCertificate(actor, { code: g.data.code, invoiceId, amount: "60" });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data).toMatchObject({ amountCents: 6000, remainingCents: 24000, invoiceBalanceCents: 14000 });
    expect((await getInvoice(actor, invoiceId)).balanceCents).toBe(14000);
    // asking for more than the certificate or the bill allows is refused
    expect((await redeemGiftCertificate(actor, { code: g.data.code, invoiceId, amount: "500" })).ok).toBe(false);
    // the updated certificate shows what's left
    const cert = (await getGiftCertificate(actor, g.data.id)).cert;
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
    expect((await certificateView(org, cert)).remainingCents).toBe(24000);
    expect((await renderCertificatePdf(org, cert)).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("applying a code messages nobody unless the box was ticked", async () => {
    const { actor, invoiceId } = await setup();
    const g = await createGiftCertificate(actor, { value: "100" });
    if (!g.ok) throw new Error();
    const r = await redeemGiftCertificate(actor, { code: g.data.code, invoiceId, amount: "40" });
    if (!r.ok) throw new Error();
    const none = await notifyGiftApplied(actor, { useId: r.data.useId, email: false, sms: false });
    expect(none).toEqual({ email: { status: "skipped" }, sms: { status: "skipped" } });
    expect(sent).toHaveLength(0);
    expect(await mailsFor(actor.organizationId, "gift_certificate.applied")).toHaveLength(0);
    expect(await systemDb().select().from(messages).where(eq(messages.organizationId, actor.organizationId))).toHaveLength(0);
  });

  it("emails and texts the customer the new bill balance and certificate balance", async () => {
    const { actor, invoiceId } = await setup(20000);
    const g = await createGiftCertificate(actor, { value: "100" });
    if (!g.ok) throw new Error();
    const r = await redeemGiftCertificate(actor, { code: g.data.code, invoiceId, amount: "40" });
    if (!r.ok) throw new Error();
    const out = await notifyGiftApplied(actor, { useId: r.data.useId, email: true, sms: true });
    expect(out.sms.status).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("+19025550142");
    expect(sent[0]).toContain("$160.00"); // bill balance left
    expect(sent[0]).toContain("$60.00"); // left on the certificate
    expect(sent[0]).toContain(g.data.code);
    const mails = await mailsFor(actor.organizationId, "gift_certificate.applied");
    expect(mails).toHaveLength(1);
    expect(mails[0].toAddress).toBe("pat@example.com");
    expect(mails[0].html).toContain("$160.00");
    expect(mails[0].html).toContain("$60.00");
  });
});

describe("certificate design options", () => {
  it("the QR code follows the website, and falls back so there is always something to scan", async () => {
    const { actor } = await setup();
    const sys = systemDb();
    await sys.update(organizations).set({ website: "https://rosswashes.example" }).where(eq(organizations.id, actor.organizationId));
    let [org] = await sys.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    expect(giftQrTarget(org)).toMatchObject({ url: "https://rosswashes.example", auto: true, source: "website" });
    await sys.update(organizations).set({ website: null }).where(eq(organizations.id, actor.organizationId));
    [org] = await sys.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    expect(giftQrTarget(org).source).toBe("quote");
    const saved = await saveGiftSettings(actor, { qrTarget: "custom", qrUrl: "https://example.com/gift" });
    expect(saved.ok).toBe(true);
    [org] = await sys.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    expect(giftQrTarget(org)).toMatchObject({ url: "https://example.com/gift", source: "custom" });
    const off = await saveGiftSettings(actor, { showQr: false });
    expect(off.ok).toBe(true);
    [org] = await sys.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    expect(giftQrTarget(org).url).toBeNull();
  });

  it("any colour, font, logo setting and wording flows to both the screen view and the PDF", async () => {
    const { actor } = await setup();
    const r = await saveGiftSettings(actor, { color: "#f4d35e", color2: "#ee964b", accent: "#7a2336", font: "serif", logoMode: "none", step2: "Say **your number** when you call.", step3: "Hand it over.", tagline: "Bright every time", showWebsite: false });
    expect(r.ok).toBe(true);
    expect((await saveGiftSettings(actor, { color: "red" })).ok).toBe(false);
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const v = await certificateView(org, { code: "RW-AAAA-BBBB", valueCents: 5000, usedCents: 0, currency: "CAD", issuedOn: null, toName: "", fromName: "", showNames: false, message: "", status: "active" });
    expect(v).toMatchObject({ color: "#f4d35e", color2: "#ee964b", accent: "#7a2336", font: "serif", hideLogo: true, logoUrl: null, step2: "Say **your number** when you call.", tagline: "Bright every time", showWebsite: false });
    const made = await createGiftCertificate(actor, { value: "50" });
    if (!made.ok) throw new Error();
    const pdf = await renderCertificatePdf(org, (await getGiftCertificate(actor, made.data.id)).cert);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("gift certificates in the client portal", () => {
  const hubFor = async (actor: Awaited<ReturnType<typeof setup>>["actor"], customerId: string) => {
    const link = await customerHubLink.orThrow(actor, { customerId });
    return (await getCustomerHub(link.url.split("/").pop()!))!;
  };

  it("shows a customer their own certificate with the balance, and nobody else's", async () => {
    const { actor, invoiceId } = await setup(20000);
    const [inv] = [await getInvoice(actor, invoiceId)];
    const customerId = inv.invoice.customerId;
    const other = await createCustomer(actor, { firstName: "Sam", lastName: "Else", email: "sam@example.com", phone: "9025550143", address: { line1: "2 Main" } });
    if (!other.ok) throw new Error();
    expect((await hubFor(actor, customerId)).gifts).toHaveLength(0);

    const mine = await createGiftCertificate(actor, { value: "300", customerId });
    const reserved = await createGiftCertificate(actor, { customerId }); // no value yet: not shown
    const theirs = await createGiftCertificate(actor, { value: "50", customerId: other.data.id });
    if (!mine.ok || !reserved.ok || !theirs.ok) throw new Error();
    let gifts = (await hubFor(actor, customerId)).gifts;
    expect(gifts.map((g) => g.code)).toEqual([mine.data.code]);
    expect(gifts[0]).toMatchObject({ valueCents: 30000, remainingCents: 30000 });
    expect((await hubFor(actor, other.data.id)).gifts.map((g) => g.code)).toEqual([theirs.data.code]);

    // using part of it updates what they see, with the bill it went on
    const r = await redeemGiftCertificate(actor, { code: mine.data.code, invoiceId, amount: "75" });
    if (!r.ok) throw new Error(r.error.message);
    gifts = (await hubFor(actor, customerId)).gifts;
    expect(gifts[0].remainingCents).toBe(22500);
    expect(gifts[0].view.remainingCents).toBe(22500);
    expect(gifts[0].uses).toMatchObject([{ amountCents: 7500 }]);

    // a cancelled one disappears; unlinking hides it too
    await voidGiftCertificate.orThrow(actor, { id: mine.data.id });
    expect((await hubFor(actor, customerId)).gifts).toHaveLength(0);
    await voidGiftCertificate.orThrow(actor, { id: mine.data.id, restore: true });
    expect((await hubFor(actor, customerId)).gifts).toHaveLength(1);
    await updateGiftCertificate.orThrow(actor, { id: mine.data.id, customerId: null });
    expect((await hubFor(actor, customerId)).gifts).toHaveLength(0);
  });

  it("links a certificate to the customer whose bill it was used on, and matches online buyers by email", async () => {
    const { actor, invoiceId } = await setup(20000);
    const customerId = (await getInvoice(actor, invoiceId)).invoice.customerId;
    const g = await createGiftCertificate(actor, { value: "100" });
    if (!g.ok) throw new Error();
    expect((await hubFor(actor, customerId)).gifts).toHaveLength(0);
    await redeemGiftCertificate.orThrow(actor, { code: g.data.code, invoiceId, amount: "10" });
    expect((await hubFor(actor, customerId)).gifts.map((x) => x.code)).toEqual([g.data.code]);

    // bought online by someone with this email: also shown
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
    const bought = await createGiftCertificate(actor, { value: "25" });
    if (!bought.ok) throw new Error();
    await systemDb().update((await import("@/server/db/schema")).giftCertificates).set({ purchaserEmail: "PAT@example.com", source: "online" }).where(eq((await import("@/server/db/schema")).giftCertificates.id, bought.data.id));
    expect((await hubFor(actor, customerId)).gifts).toHaveLength(2);
    expect(org.id).toBe(actor.organizationId);
  });
});

describe("owner signature on the certificate", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  it("saves a signature and shows it, with the signer's name, on the view and the PDF", async () => {
    const { actor } = await setup();
    const g = await createGiftCertificate(actor, { value: "100" });
    if (!g.ok) throw new Error();
    const load = async () => {
      const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
      return { org, cert: (await getGiftCertificate(actor, g.data.id)).cert };
    };
    let { org, cert } = await load();
    expect((await certificateView(org, cert)).signatureUrl).toBeNull();

    await saveGiftSettings.orThrow(actor, { signerName: "Jane Ross, Owner" });
    expect((await setGiftSignature(actor, { dataUrl: "data:image/png;base64,AAAA" })).ok).toBe(false); // not a real image
    expect((await setGiftSignature(actor, { dataUrl: "data:text/html;base64,PGI+" })).ok).toBe(false);
    await setGiftSignature.orThrow(actor, { dataUrl: PNG });
    ({ org, cert } = await load());
    const v = await certificateView(org, cert, { absoluteLogo: true });
    expect(v.signatureUrl).toMatch(new RegExp(`/api/gift-signature/${actor.organizationId}\\?v=`));
    expect(v.signerName).toBe("Jane Ross, Owner");
    expect((await renderCertificatePdf(org, cert)).subarray(0, 4).toString()).toBe("%PDF");

    await setGiftSignature.orThrow(actor, { dataUrl: null });
    ({ org, cert } = await load());
    expect((await certificateView(org, cert)).signatureUrl).toBeNull();
  });
});

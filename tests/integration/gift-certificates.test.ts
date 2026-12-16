import { describe, expect, it } from "vitest";
import { createCustomer } from "@/server/domain/customers";
import { createJob, transitionJobStatus } from "@/server/domain/jobs";
import { createInvoiceFromJob, getInvoice, issueInvoice } from "@/server/domain/invoices";
import { refundPayment } from "@/server/domain/payments";
import { systemDb } from "@/server/db/client";
import { payments } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { trialBalance } from "@/server/domain/accounting";
import { createGiftCertificate, getGiftCertificate, listGiftCertificates, lookupGiftCertificate, redeemGiftCertificate, updateGiftCertificate, voidGiftCertificate } from "@/server/domain/gift-certificates";
import { businessSlot, createOrgWithOwner, addMember } from "../support/factories";

async function openInvoice(priceCents = 20000) {
  const o = await createOrgWithOwner("Ross' Washes");
  const c = await createCustomer(o.actor, { firstName: "Gift", lastName: "Redeemer", email: "g@example.com", address: { line1: "1 Main" } });
  if (!c.ok) throw new Error();
  const j = await createJob(o.actor, { customerId: c.data.id, items: [{ name: "Windows", quantity: 1, unitPriceCents: priceCents, taxRateBps: 0 }], startsAt: businessSlot().toISOString() });
  if (!j.ok) throw new Error(j.error.message);
  await transitionJobStatus(o.actor, { id: j.data.id, to: "started" });
  await transitionJobStatus(o.actor, { id: j.data.id, to: "completed" });
  const inv = await createInvoiceFromJob(o.actor, { jobId: j.data.id });
  if (!inv.ok) throw new Error(inv.error.message);
  await issueInvoice(o.actor, { id: inv.data.id });
  return { ...o, invoiceId: inv.data.id };
}

describe("gift certificates", () => {
  it("makes a numbered certificate from the business's initials and logs it", async () => {
    const { actor } = await createOrgWithOwner("Ross' Washes");
    const r = await createGiftCertificate(actor, { value: "550", toName: "Sam" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.code).toMatch(/^RW-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    const g = await getGiftCertificate(actor, r.data.id);
    expect(g.cert.valueCents).toBe(55000);
    expect(g.cert.status).toBe("active");
    expect((await listGiftCertificates(actor)).stats.outstandingCents).toBe(55000);
    // loose typing still finds it
    const loose = await lookupGiftCertificate(actor, r.data.code.toLowerCase().replace(/-/g, " "));
    expect(loose?.id).toBe(r.data.id);
  });

  it("a number made without a value is a draft until a value is added", async () => {
    const { actor } = await createOrgWithOwner();
    const r = await createGiftCertificate(actor, {});
    if (!r.ok) throw new Error();
    expect((await getGiftCertificate(actor, r.data.id)).cert.status).toBe("draft");
    expect((await updateGiftCertificate(actor, { id: r.data.id, value: "75" })).ok).toBe(true);
    const g = await getGiftCertificate(actor, r.data.id);
    expect(g.cert.status).toBe("active");
    expect(g.cert.issuedOn).toBeTruthy();
  });

  it("takes value off an invoice, keeps the balance, and the books stay balanced", async () => {
    const { actor, invoiceId } = await openInvoice(20000);
    const g = await createGiftCertificate(actor, { value: "300" });
    if (!g.ok) throw new Error();
    const first = await redeemGiftCertificate(actor, { code: g.data.code, invoiceId });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.amountCents).toBe(20000); // capped at the bill
    expect(first.data.remainingCents).toBe(10000);
    const inv = await getInvoice(actor, invoiceId);
    expect(inv.invoice.status).toBe("paid");
    const after = await getGiftCertificate(actor, g.data.id);
    expect(after.cert.status).toBe("active");
    expect(after.uses).toHaveLength(1);
    expect((await trialBalance(actor)).balanced).toBe(true);
    // already paid: no second use
    expect((await redeemGiftCertificate(actor, { code: g.data.code, invoiceId })).ok).toBe(false);
  });

  it("marks a certificate used when its value runs out, and refuses voided or unknown ones", async () => {
    const { actor, invoiceId } = await openInvoice(20000);
    const small = await createGiftCertificate(actor, { value: "50" });
    if (!small.ok) throw new Error();
    expect((await redeemGiftCertificate(actor, { code: small.data.code, invoiceId, amount: "60" })).ok).toBe(false);
    expect((await redeemGiftCertificate(actor, { code: small.data.code, invoiceId })).ok).toBe(true);
    expect((await getGiftCertificate(actor, small.data.id)).cert.status).toBe("used");
    expect((await redeemGiftCertificate(actor, { code: small.data.code, invoiceId })).ok).toBe(false);

    const gone = await createGiftCertificate(actor, { value: "100" });
    if (!gone.ok) throw new Error();
    await voidGiftCertificate(actor, { id: gone.data.id });
    const v = await redeemGiftCertificate(actor, { code: gone.data.code, invoiceId });
    expect(v.ok).toBe(false);
    expect((await redeemGiftCertificate(actor, { code: "ZZ-AAAA-BBBB", invoiceId })).ok).toBe(false);
  });

  it("another business can't use or see your certificate; technicians can't make them", async () => {
    const a = await createOrgWithOwner("Alpha Cleaning");
    const g = await createGiftCertificate(a.actor, { value: "100" });
    if (!g.ok) throw new Error();
    const other = await openInvoice(10000);
    expect((await redeemGiftCertificate(other.actor, { code: g.data.code, invoiceId: other.invoiceId })).ok).toBe(false);
    expect(await lookupGiftCertificate(other.actor, g.data.code)).toBeNull();
    const tech = await addMember(a.actor, "technician", "Tech Gift");
    expect((await createGiftCertificate(tech.actor, { value: "10" })).ok).toBe(false);
  });

  it("a payment made with a gift certificate can't be refunded as money", async () => {
    const { actor, invoiceId } = await openInvoice(10000);
    const g = await createGiftCertificate(actor, { value: "100" });
    if (!g.ok) throw new Error();
    await redeemGiftCertificate(actor, { code: g.data.code, invoiceId });
    const [p] = await systemDb().select().from(payments).where(eq(payments.invoiceId, invoiceId));
    const r = await refundPayment(actor, { paymentId: p.id, amount: "50", reason: "test" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/gift certificate/i);
  });
});

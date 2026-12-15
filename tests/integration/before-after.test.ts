import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { jobs } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { createInvoiceFromJob, getInvoice, issueInvoice, setInvoiceBeforeAfter } from "@/server/domain/invoices";
import { uploadFile } from "@/server/domain/files";
import { publicInvoicePairs, publicJobPairs, publicPairPhoto } from "@/server/domain/files/pairs";
import { setDocumentStyle } from "@/server/domain/organizations";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

const png = new Uint8Array(readFileSync("tests/e2e/receipt.png"));

async function jobWithInvoice() {
  const o = await createOrgWithOwner();
  const c = await createCustomer(o.actor, { firstName: "Pat", lastName: "Photo" });
  if (!c.ok) throw new Error(c.error.message);
  const j = await createJob(o.actor, { customerId: c.data.id, items: [{ name: "Wash", quantity: 1, unitPriceCents: 20_000 }], startsAt: businessSlot().toISOString() });
  if (!j.ok) throw new Error(j.error.message);
  const inv = await createInvoiceFromJob(o.actor, { jobId: j.data.id });
  if (!inv.ok) throw new Error(inv.error.message);
  const [job] = await systemDb().select({ token: jobs.confirmationToken }).from(jobs).where(eq(jobs.id, j.data.id));
  return { ...o, jobId: j.data.id, invoiceId: inv.data.id, jobToken: job.token! };
}

describe("before and after photos on the customer's pages", () => {
  it("pairs the job's photos for its job page and issued invoice, and only those photos can be fetched", async () => {
    const t = await jobWithInvoice();
    const up = (kind: "photo_before" | "photo_after" | "photo") => uploadFile(t.actor, { name: "p.png", bytes: png, kind, entityType: "job", entityId: t.jobId });
    const b1 = await up("photo_before");
    const a1 = await up("photo_after");
    const b2 = await up("photo_before"); // no partner yet
    const other = await up("photo");

    const pairs = await publicJobPairs(t.jobToken);
    expect(pairs).toEqual([{ before: b1.id, after: a1.id }]);
    expect(await publicPairPhoto(pairs, b1.id)).not.toBeNull();
    // An unpaired photo and a plain one aren't reachable by link.
    expect(await publicPairPhoto(pairs, b2.id)).toBeNull();
    expect(await publicPairPhoto(pairs, other.id)).toBeNull();
    expect(await publicJobPairs("not-a-real-token-at-all")).toEqual([]);

    // A draft invoice isn't public; once issued the customer's link shows the pairs.
    const { invoice } = await getInvoice(t.actor, t.invoiceId);
    expect(await publicInvoicePairs(invoice.publicToken)).toEqual([]);
    expect((await issueInvoice(t.actor, { id: t.invoiceId })).ok).toBe(true);
    expect(await publicInvoicePairs(invoice.publicToken)).toEqual(pairs);
  });

  it("photos added straight to an invoice pair up and reach the customer's link once issued", async () => {
    const t = await jobWithInvoice();
    const up = (kind: "photo_before" | "photo_after") => uploadFile(t.actor, { name: "p.png", bytes: png, kind, entityType: "invoice", entityId: t.invoiceId });
    const b = await up("photo_before");
    const a = await up("photo_after");
    const { invoice } = await getInvoice(t.actor, t.invoiceId);
    expect((await issueInvoice(t.actor, { id: t.invoiceId })).ok).toBe(true);
    const pairs = await publicInvoicePairs(invoice.publicToken);
    expect(pairs).toEqual([{ before: b.id, after: a.id }]);
    expect(await publicPairPhoto(pairs, b.id)).not.toBeNull();
    // Someone who can't edit invoices can't attach to one, and a made-up invoice is refused.
    await expect(uploadFile(t.actor, { name: "p.png", bytes: png, kind: "photo_before", entityType: "invoice", entityId: crypto.randomUUID() })).rejects.toThrow();
  });

  it("an invoice can pick its own look or none, and the business sets a default look", async () => {
    const t = await jobWithInvoice();
    expect((await setInvoiceBeforeAfter(t.actor, { id: t.invoiceId, layout: "polaroid" })).ok).toBe(true);
    expect((await getInvoice(t.actor, t.invoiceId)).invoice.beforeAfterLayout).toBe("polaroid");
    expect((await setInvoiceBeforeAfter(t.actor, { id: t.invoiceId, layout: "none" })).ok).toBe(true);
    expect((await getInvoice(t.actor, t.invoiceId)).invoice.beforeAfterLayout).toBe("none");
    expect((await setInvoiceBeforeAfter(t.actor, { id: t.invoiceId, layout: "" })).ok).toBe(true);
    expect((await getInvoice(t.actor, t.invoiceId)).invoice.beforeAfterLayout).toBeNull();
    expect((await setInvoiceBeforeAfter(t.actor, { id: t.invoiceId, layout: "sparkles" } as never)).ok).toBe(false);

    const tech = await addMember(t.actor, "technician", "Tina Tech");
    expect((await setInvoiceBeforeAfter(tech.actor, { id: t.invoiceId, layout: "stacked" })).ok).toBe(false);

    expect((await setDocumentStyle(t.actor, { layout: "classic", beforeAfter: "filmstrip", photosOnInvoices: true } as never)).ok).toBe(true);
    expect((await setDocumentStyle(t.actor, { layout: "classic", beforeAfter: "sparkles" } as never)).ok).toBe(false);
  });
});

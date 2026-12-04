import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { estimates, organizations } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createEstimate } from "@/server/domain/estimates";
import { setDocumentStyle } from "@/server/domain/organizations";
import { resolveDocStyle, textOn } from "@/lib/doc-style";
import { addMember, createOrgWithOwner } from "../support/factories";

describe("invoice and estimate look", () => {
  it("saves the look, uses its default terms on new estimates, and only managers can change it", async () => {
    const o = await createOrgWithOwner("Doc Co");
    const r = await setDocumentStyle(o.actor, { layout: "modern", accent: "#1d4ed8", font: "serif", invoiceTitle: "Tax invoice", estimateTitle: "Quote", showUnitPrice: false, showQuantity: true, showTaxNumber: true, thankYou: "Thanks!", footer: "Licensed and insured", invoiceTerms: "", estimateTerms: "Good for 30 days." });
    expect(r.ok).toBe(true);
    const [org] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, o.actor.organizationId));
    const s = resolveDocStyle(org.settings.documents, null);
    expect(s).toMatchObject({ layout: "modern", accent: "#1d4ed8", font: "serif", invoiceTitle: "Tax invoice", estimateTitle: "Quote", showUnitPrice: false, thankYou: "Thanks!" });
    expect(org.settings.documents?.invoiceTerms).toBeNull();

    const c = await createCustomer(o.actor, { firstName: "Terms" });
    if (!c.ok) throw new Error();
    const est = await createEstimate(o.actor, { customerId: c.data.id, items: [{ name: "Wash", quantity: 1, unitPriceCents: 10_000 }] } as never);
    if (!est.ok) throw new Error(est.error.message);
    const [row] = await systemDb().select({ terms: estimates.terms }).from(estimates).where(eq(estimates.id, est.data.id));
    expect(row.terms).toBe("Good for 30 days.");

    expect((await setDocumentStyle(o.actor, { layout: "classic", accent: "teal" } as never)).ok).toBe(false);
    const tech = await addMember(o.actor, "technician", "Tom Tech");
    expect((await setDocumentStyle(tech.actor, { layout: "bold" } as never)).ok).toBe(false);
  });

  it("falls back to the brand colour and picks readable text on it", () => {
    expect(resolveDocStyle(null, "#be123c").accent).toBe("#be123c");
    expect(resolveDocStyle({ accent: "nope" }, null).accent).toBe("#0f766e");
    expect(textOn("#111827")).toBe("#ffffff");
    expect(textOn("#fde047")).toBe("#111827");
  });
});

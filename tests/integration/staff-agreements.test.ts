import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { format, addDays } from "date-fns";
import { systemDb } from "@/server/db/client";
import { organizations, outboundEmails, staffAgreements } from "@/server/db/schema";
import { listTemplates } from "@/server/domain/plans";
import {
  buildStaffAgreementPdf,
  getPublicStaffAgreement,
  prepareStaffAgreement,
  signStaffAgreement,
  signStaffInPerson,
  uploadStaffAgreement,
  readStaffAgreementFile,
  getPublicStaffPacket,
} from "@/server/domain/staff-agreements";
import { PDFDocument } from "pdf-lib";
import { createCustomer } from "@/server/domain/customers";
import { createPlan, getPlan, preparePlanForSignature, signPlanInPerson } from "@/server/domain/plans";
import { processEvents } from "@/server/events/processor";
import { createOrgWithOwner, expectDbError } from "../support/factories";

const SIG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const meta = { ip: "203.0.113.5", userAgent: "test" };

async function org(country: "CA" | "US") {
  const o = await createOrgWithOwner();
  await systemDb().update(organizations).set({ country, province: country === "US" ? "TX" : "PE", legalName: "Harbour Glass Ltd." }).where(eq(organizations.id, o.organizationId));
  await systemDb().execute(sql`delete from agreement_templates where kind is not null and organization_id = ${o.organizationId}`);
  await systemDb().execute(sql`update organizations set settings = settings - 'staffAgreementsSeeded' - 'agreementsSeeded' where id = ${o.organizationId}`);
  const t = await listTemplates(o.actor);
  const pick = (kind: string) => t.find((x) => x.kind === kind)!;
  return { ...o, pick };
}

const form = (templateId: string, userId: string, over: Record<string, unknown> = {}) => ({
  userId,
  templateId,
  startDate: format(addDays(new Date(), 3), "yyyy-MM-dd"),
  supervisor: "Pat Owner, Owner",
  wage: "$18.00 per hour",
  ...over,
});

describe("employee agreements", () => {
  it("seeds the matching country's templates, with different legal wording", async () => {
    const us = await org("US");
    const ca = await org("CA");
    expect(us.pick("staff_technician").body).toContain("Form W-2");
    expect(us.pick("staff_technician").body).toContain("At-Will");
    expect(ca.pick("staff_technician").body).toContain("T4");
    expect(ca.pick("staff_technician").body).not.toContain("At-Will");
    expect(ca.pick("staff_noncompete").body).toContain("100 kilometres");
    expect(us.pick("staff_noncompete").body).toContain("100 miles");
    // plan templates are still there beside them
    expect(us.pick("quarterly")).toBeTruthy();
  });

  it("fills every blank for all three agreements, in both countries", async () => {
    for (const country of ["CA", "US"] as const) {
      const o = await org(country);
      for (const kind of ["staff_technician", "staff_sales", "staff_noncompete"]) {
        const r = await prepareStaffAgreement(o.actor, form(o.pick(kind).id, o.actor.userId!, { commissionOneTime: "15% of the job price" }) as never);
        if (!r.ok) throw new Error(`${country} ${kind}: ${r.error.message}`);
        const a = (await systemDb().select().from(staffAgreements).where(eq(staffAgreements.id, r.data.id)))[0];
        expect(a.renderedBody).toContain("Harbour Glass Ltd.");
        expect(a.renderedBody).not.toMatch(/\{\{|\[[A-Z ]{3,}\]/);
        expect(a.renderedBody).toContain(country === "US" ? "Texas" : "Prince Edward Island");
      }
    }
  });

  it("an adult signs from the link, and a second signing changes nothing", async () => {
    const o = await org("US");
    const r = await prepareStaffAgreement(o.actor, form(o.pick("staff_technician").id, o.actor.userId!) as never);
    if (!r.ok) throw new Error(r.error.message);
    const token = r.data.url.split("/").pop()!;
    await signStaffAgreement({ token, signerName: "Owner Person", signatureImage: SIG, agree: true }, meta);
    const again = await signStaffAgreement({ token, signerName: "Owner Person", signatureImage: SIG, agree: true }, meta);
    expect(again.alreadySigned).toBe(true);
    const pub = await getPublicStaffAgreement(token);
    expect(pub!.agreement.status).toBe("signed");
    expect(pub!.agreement.signedVia).toBe("link");
    await expectDbError(systemDb().update(staffAgreements).set({ renderedBody: "changed" }).where(eq(staffAgreements.id, r.data.id)), /cannot be changed/);
    const pdf = await buildStaffAgreementPdf(r.data.id);
    expect(Buffer.from(pdf!.bytes).subarray(0, 4).toString()).toBe("%PDF");
    // the signed copy is emailed to the employee once, with the PDF attached (no provider here, so it is recorded as not sent)
    await processEvents();
    await processEvents();
    const mails = await systemDb().select().from(outboundEmails).where(eq(outboundEmails.entityId, r.data.id));
    expect(mails.filter((m) => m.category === "team.agreement_copy")).toHaveLength(1);
  });

  it("a minor's agreement needs the parent or guardian's signature too", async () => {
    const o = await org("CA");
    const bad = await prepareStaffAgreement(o.actor, form(o.pick("staff_sales").id, o.actor.userId!, { isMinor: true }) as never);
    expect(bad.ok).toBe(false);
    const r = await prepareStaffAgreement(o.actor, form(o.pick("staff_sales").id, o.actor.userId!, { isMinor: true, guardianName: "Gail Guardian", guardianEmail: "gail@example.com" }) as never);
    if (!r.ok) throw new Error(r.error.message);
    const token = r.data.url.split("/").pop()!;
    expect((await systemDb().select().from(staffAgreements).where(eq(staffAgreements.id, r.data.id)))[0].renderedBody).toContain("Parent or Guardian Consent");
    await expect(signStaffAgreement({ token, signerName: "Young Rep", signatureImage: SIG, agree: true }, meta)).rejects.toThrow(/parent or guardian/i);
    await signStaffAgreement({ token, signerName: "Young Rep", signatureImage: SIG, guardianName: "Gail Guardian", guardianSignature: SIG, agree: true }, meta);
    const a = (await systemDb().select().from(staffAgreements).where(eq(staffAgreements.id, r.data.id)))[0];
    expect(a.guardianSignatureId).toBeTruthy();
    expect(a.signatureId).toBeTruthy();
    await processEvents();
    await processEvents();
    const mails = await systemDb().select().from(outboundEmails).where(eq(outboundEmails.entityId, r.data.id));
    expect(mails.filter((m) => m.category === "team.agreement_copy").map((m) => m.toAddress).sort()).toHaveLength(2);
  });

  it("can be signed in person, and a withdrawn agreement can't be signed", async () => {
    const o = await org("US");
    const r = await prepareStaffAgreement(o.actor, form(o.pick("staff_noncompete").id, o.actor.userId!) as never);
    if (!r.ok) throw new Error(r.error.message);
    const s = await signStaffInPerson(o.actor, { id: r.data.id, signerName: "Rep Person", signatureImage: SIG, agree: true } as never);
    expect(s.ok).toBe(true);
    expect((await systemDb().select().from(staffAgreements).where(eq(staffAgreements.id, r.data.id)))[0].signedVia).toBe("in_person");
    const r2 = await prepareStaffAgreement(o.actor, form(o.pick("staff_technician").id, o.actor.userId!) as never);
    if (!r2.ok) throw new Error(r2.error.message);
    await systemDb().update(staffAgreements).set({ status: "void" }).where(eq(staffAgreements.id, r2.data.id));
    await expect(signStaffAgreement({ token: r2.data.url.split("/").pop()!, signerName: "X Person", signatureImage: SIG, agree: true }, meta)).rejects.toThrow(/no longer be signed/);
  });

  it("a customer can sign a plan agreement in person", async () => {
    const o = await org("CA");
    const c = await createCustomer(o.actor, { firstName: "Ann", lastName: "Lee", email: "ann@example.com", address: { line1: "1 Water St", city: "Town" } });
    if (!c.ok) throw new Error();
    const p = await createPlan(o.actor, { customerId: c.data.id, name: "Windows", frequency: "twice_per_year", startDate: format(addDays(new Date(), 2), "yyyy-MM-dd"), termMonths: 12, discountPercent: 0, items: [{ name: "Windows", quantity: 1, unitPriceCents: 15000, taxRateBps: 1500, durationMinutes: 90 }] } as never);
    if (!p.ok) throw new Error(p.error.message);
    const bad = await signPlanInPerson(o.actor, { id: p.data.id, signerName: "Ann Lee", signatureImage: SIG, agree: true } as never);
    expect(bad.ok).toBe(false); // nothing prepared yet
    await preparePlanForSignature(o.actor, { id: p.data.id, templateId: null });
    const ok = await signPlanInPerson(o.actor, { id: p.data.id, signerName: "Ann Lee", signatureImage: SIG, agree: true } as never);
    expect(ok.ok).toBe(true);
    expect((await getPlan(o.actor, p.data.id)).plan.status).toBe("active");
    await processEvents();
    await processEvents();
    const mails = await systemDb().select().from(outboundEmails).where(eq(outboundEmails.organizationId, o.organizationId));
    expect(mails.filter((m) => m.category === "service_plan.agreement_copy")).toHaveLength(1);
  });

  it("one person signs several waiting agreements in one go, and a PDF the business uploaded is signed too", async () => {
    const o = await org("US");
    const a = await prepareStaffAgreement(o.actor, form(o.pick("staff_technician").id, o.actor.userId!) as never);
    const b = await prepareStaffAgreement(o.actor, form(o.pick("staff_noncompete").id, o.actor.userId!) as never);
    if (!a.ok || !b.ok) throw new Error("prepare failed");
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]).drawText("Onboarding form");
    doc.addPage([612, 792]);
    const up = await uploadStaffAgreement(o.actor, { userId: o.actor.userId!, title: "Onboarding form", fileName: "onboarding form.pdf", bytes: await doc.save() });
    if (!up.ok) throw new Error(up.error.message);
    const notPdf = await uploadStaffAgreement(o.actor, { userId: o.actor.userId!, title: "Nope", fileName: "x.pdf", bytes: new TextEncoder().encode("hello") }).catch((e) => e);
    expect(notPdf).toBeInstanceOf(Error);

    const token = a.data.url.split("/").pop()!;
    const packet = await getPublicStaffPacket(token);
    expect(packet!.waiting.map((w) => w.title)).toContain("Onboarding form");
    expect(packet!.waiting).toHaveLength(3);
    expect((await readStaffAgreementFile(up.data.id))?.bytes.byteLength).toBeGreaterThan(100);
    expect(await readStaffAgreementFile(a.data.id)).toBeNull();

    // printing the name once signs all three, from the first agreement's link
    const r = await signStaffAgreement({ token, signerName: "Owner Person", signatureImage: SIG, agree: true }, meta);
    expect(r.signed).toBe(3);
    const rows = await systemDb().select().from(staffAgreements).where(eq(staffAgreements.userId, o.actor.userId!));
    expect(rows.filter((x) => x.status === "signed")).toHaveLength(3);
    // the uploaded PDF comes first, with the signature page after it
    const pdf = await buildStaffAgreementPdf(up.data.id);
    const out = await PDFDocument.load(pdf!.bytes);
    expect(out.getPageCount()).toBeGreaterThanOrEqual(3);
    // nothing left waiting
    const again = await signStaffAgreement({ token, signerName: "Owner Person", signatureImage: SIG, agree: true }, meta);
    expect(again.alreadySigned).toBe(true);
  });

  it("signs in person together, and accepts a typed name when no drawing is sent", async () => {
    const o = await org("CA");
    const a = await prepareStaffAgreement(o.actor, form(o.pick("staff_technician").id, o.actor.userId!) as never);
    const b = await prepareStaffAgreement(o.actor, form(o.pick("staff_sales").id, o.actor.userId!) as never);
    if (!a.ok || !b.ok) throw new Error("prepare failed");
    const s = await signStaffInPerson(o.actor, { id: a.data.id, ids: [a.data.id, b.data.id], signerName: "Rep Person", agree: true } as never);
    expect(s.ok && s.data.signed).toBe(2);
    const pdf = await buildStaffAgreementPdf(b.data.id);
    expect(Buffer.from(pdf!.bytes).subarray(0, 4).toString()).toBe("%PDF");
  });
});

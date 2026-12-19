import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { onboardingCompletions } from "@/server/db/schema";
import { completeOnboardingItem, myOnboarding, onboardingOverview, signOnboardingAgreements } from "@/server/domain/team/hub";
import { buildOnboardingSignedPdf, readOnboardingFile, saveOnboardingAgreement } from "@/server/domain/team/onboarding-files";
import { addMember, createOrgWithOwner } from "../support/factories";

const SIG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function pdf(text: string) {
  const d = await PDFDocument.create();
  d.addPage([612, 792]).drawText(text);
  return d.save();
}

describe("onboarding agreements", () => {
  it("takes the business's own PDF, and one printed name signs every agreement waiting", async () => {
    const o = await createOrgWithOwner();
    const tech = await addMember(o.actor, "technician", "New Hire");
    const hire = tech.actor;

    const text = await saveOnboardingAgreement(o.actor, { title: "Code of conduct", body: "Be kind on every job.", required: true });
    const file = await saveOnboardingAgreement(o.actor, { title: "Safety policy", required: true, file: { name: "safety policy.pdf", bytes: await pdf("Ladder safety") } });
    if (!text.ok || !file.ok) throw new Error("save failed");

    // nothing at all is rejected, and so is something that isn't a PDF
    expect((await saveOnboardingAgreement(o.actor, { title: "Empty", required: true })).ok).toBe(false);
    await expect(saveOnboardingAgreement(o.actor, { title: "Fake", required: true, file: { name: "x.pdf", bytes: new TextEncoder().encode("not a pdf") } })).rejects.toThrow(/isn't a PDF/);

    // the new hire sees both, can read the PDF, and the owner's team page lists the file name
    const mine = await myOnboarding(hire);
    expect(mine.items.map((i) => i.title).sort()).toEqual(["Code of conduct", "Safety policy"]);
    expect((await readOnboardingFile(hire, file.data.id))?.bytes.byteLength).toBeGreaterThan(100);
    expect(await readOnboardingFile(hire, text.data.id)).toBeNull();
    const overview = await onboardingOverview(o.actor);
    expect(overview.items.find((i) => i.id === file.data.id)?.fileName).toBe("safety policy.pdf");

    // a name that is too short, or an agreement from another business, is refused
    expect((await signOnboardingAgreements(hire, { itemIds: [text.data.id, file.data.id], signedName: "Al", signatureImage: SIG })).ok).toBe(false);
    const other = await createOrgWithOwner();
    expect((await signOnboardingAgreements(other.actor, { itemIds: [text.data.id], signedName: "Some Body", signatureImage: SIG })).ok).toBe(false);

    // printing the name once signs both
    const r = await signOnboardingAgreements(hire, { itemIds: [text.data.id, file.data.id], signedName: "New Hire", signatureImage: SIG, ip: "203.0.113.9" });
    expect(r.ok).toBe(true);
    const rows = await systemDb().select().from(onboardingCompletions).where(eq(onboardingCompletions.userId, hire.userId!));
    expect(rows).toHaveLength(2);
    expect(rows.every((x) => x.signatureImage === SIG && x.signedName === "New Hire")).toBe(true);
    expect(rows.find((x) => x.itemId === file.data.id)?.signedBody).toContain("PDF document: safety policy.pdf");

    // signing again changes nothing
    await signOnboardingAgreements(hire, { itemIds: [text.data.id, file.data.id], signedName: "New Hire", signatureImage: SIG });
    expect(await systemDb().select().from(onboardingCompletions).where(eq(onboardingCompletions.userId, hire.userId!))).toHaveLength(2);

    // the signed copy of the uploaded PDF is the original page plus a signature page; the text one is a normal PDF
    const signedFile = await buildOnboardingSignedPdf(hire, file.data.id, hire.userId!);
    expect((await PDFDocument.load(signedFile.bytes)).getPageCount()).toBeGreaterThanOrEqual(2);
    const signedText = await buildOnboardingSignedPdf(o.actor, text.data.id, hire.userId!);
    expect(signedText.filename).toContain("Code of conduct");
    // someone else can't pull a stranger's copy
    const peer = await addMember(o.actor, "technician", "Other Hire");
    await expect(buildOnboardingSignedPdf(peer.actor, text.data.id, hire.userId!)).rejects.toThrow();

    // a PDF that has been signed can't be swapped out
    await expect(saveOnboardingAgreement(o.actor, { id: file.data.id, title: "Safety policy", required: true, file: { name: "v2.pdf", bytes: await pdf("changed") } })).rejects.toThrow(/already signed/);
  });

  it("still accepts the older typed-name signing for a single item", async () => {
    const o = await createOrgWithOwner();
    const a = await saveOnboardingAgreement(o.actor, { title: "Old style", body: "Text", required: true });
    if (!a.ok) throw new Error("save failed");
    expect((await completeOnboardingItem(o.actor, { itemId: a.data.id, signedName: "Pat Owner" })).ok).toBe(true);
    const [row] = await systemDb().select().from(onboardingCompletions).where(and(eq(onboardingCompletions.itemId, a.data.id)));
    expect(row.signatureImage).toBeNull();
    expect(row.signedName).toBe("Pat Owner");
  });

  it("an agreement can be for only certain people: others don't see it and can't sign it", async () => {
    const o = await createOrgWithOwner();
    const a = await addMember(o.actor, "technician", "Picked Hire");
    const b = await addMember(o.actor, "technician", "Other Hire");
    const everyone = await saveOnboardingAgreement(o.actor, { title: "Code of conduct", body: "Be kind.", required: true });
    const mineOnly = await saveOnboardingAgreement(o.actor, { title: "Sales rep terms", body: "Commission terms.", required: true, assignedUserIds: [a.actor.userId!] });
    if (!everyone.ok || !mineOnly.ok) throw new Error("save failed");

    expect((await myOnboarding(a.actor)).items.map((i) => i.title).sort()).toEqual(["Code of conduct", "Sales rep terms"]);
    expect((await myOnboarding(b.actor)).items.map((i) => i.title)).toEqual(["Code of conduct"]);
    expect((await signOnboardingAgreements(b.actor, { itemIds: [mineOnly.data.id], signedName: "Other Hire", signatureImage: SIG })).ok).toBe(false);
    expect((await signOnboardingAgreements(a.actor, { itemIds: [mineOnly.data.id, everyone.data.id], signedName: "Picked Hire", signatureImage: SIG })).ok).toBe(true);

    // editing without a list keeps it; choosing everyone clears it
    await saveOnboardingAgreement(o.actor, { id: mineOnly.data.id, title: "Sales rep terms", body: "Commission terms v2.", required: true });
    expect((await myOnboarding(b.actor)).items).toHaveLength(1);
    await saveOnboardingAgreement(o.actor, { id: mineOnly.data.id, title: "Sales rep terms", body: "Commission terms v2.", required: true, assignedUserIds: null });
    expect((await myOnboarding(b.actor)).items).toHaveLength(2);
  });
});

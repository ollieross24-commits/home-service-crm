import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { formSubmissions, leadSources, leads, notifications } from "@/server/db/schema";
import { adSource, defaultFormFields, getForm, getPublicForm, saveForm, submitForm } from "@/server/domain/forms";
import { setMetaPixel } from "@/server/domain/organizations";
import { processEvents } from "@/server/events/processor";
import { addMember, createOrgWithOwner } from "../support/factories";

const ip = () => `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

async function setup() {
  const o = await createOrgWithOwner();
  const fields = [...(await defaultFormFields(o.actor)), { id: "storeys", label: "How many storeys?", type: "select" as const, required: true, options: ["1", "2", "3+"], mapTo: "none" as const }];
  const f = await saveForm.orThrow(o.actor, { name: "Spring quote", fields, settings: { sourceKey: "facebook", askConsent: true, successMessage: "Got it!" } });
  return { ...o, f };
}

describe("website forms", () => {
  it("a submission becomes a lead: name split, contact, address, services, extra answers in notes, source and UTM, consent", async () => {
    const o = await setup();
    const r = await submitForm(o.f.publicId, { name: "Mary Ann Smith", phone: "(902) 555-0123", email: "mary@example.com", address: "4 Pine Rd", services: ["Window Cleaning", "Gutter Cleaning"], message: "Big house", storeys: "2", _consent: "yes" }, { ip: ip(), pageUrl: "https://rosswashes.ca/quote?utm_source=facebook&utm_campaign=spring" });
    expect(r.ok && r.data.successMessage).toBe("Got it!");
    const [l] = await systemDb().select({ l: leads, src: leadSources.key }).from(leads).leftJoin(leadSources, eq(leadSources.id, leads.sourceId)).where(eq(leads.organizationId, o.actor.organizationId));
    expect(l.l).toMatchObject({ firstName: "Mary", lastName: "Ann Smith", phone: "(902) 555-0123", email: "mary@example.com", addressLine1: "4 Pine Rd", servicesInterested: ["Window Cleaning", "Gutter Cleaning"], utmSource: "facebook", utmCampaign: "spring", createdBy: null });
    expect(l.l.message).toBe("Form: Spring quote\nBig house\nHow many storeys?: 2");
    expect(l.src).toBe("facebook");
    expect(l.l.marketingConsentAt).not.toBeNull();
    const d = await getForm(o.actor, o.f.id);
    expect(d.submissions).toHaveLength(1);
    expect(d.submissions[0].s.pageUrl).toMatch(/rosswashes\.ca/);
    await processEvents();
    const n = await systemDb().select().from(notifications).where(eq(notifications.userId, o.actor.userId!));
    expect(n.some((x) => x.type === "lead.created")).toBe(true);
  });

  it("ad clicks are credited to the ad platform whatever the form's default source; the Meta Pixel reaches the hosted form", async () => {
    const o = await createOrgWithOwner();
    const f = await saveForm.orThrow(o.actor, { name: "Ad form", fields: await defaultFormFields(o.actor), settings: { sourceKey: "website" } });
    await submitForm(f.publicId, { name: "Ig Person", email: "ig@example.com" }, { ip: ip(), pageUrl: "https://squall.test/f/x?utm_source=ig&utm_campaign=Spring%20promo&utm_content=Before%20and%20after" });
    await submitForm(f.publicId, { name: "Click Person", email: "fb@example.com" }, { ip: ip(), pageUrl: "https://squall.test/f/x?fbclid=IwAR123" });
    await submitForm(f.publicId, { name: "Plain Person", email: "p@example.com" }, { ip: ip(), pageUrl: "https://squall.test/f/x" });
    const rows = await systemDb().select({ name: leads.firstName, src: leadSources.key, campaign: leads.utmCampaign }).from(leads).leftJoin(leadSources, eq(leadSources.id, leads.sourceId)).where(eq(leads.organizationId, o.actor.organizationId));
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by.Ig).toMatchObject({ src: "instagram", campaign: "Spring promo" });
    expect(by.Click.src).toBe("facebook");
    expect(by.Plain.src).toBe("website");
    expect(adSource("Google_Ads")).toBe("google");

    expect((await setMetaPixel(o.actor, { pixelId: "abc" })).ok).toBe(false);
    expect((await setMetaPixel(o.actor, { pixelId: "1234567890123456" })).ok).toBe(true);
    expect((await getPublicForm(f.publicId))?.metaPixelId).toBe("1234567890123456");
  });

  it("validates required answers, email and phone format, and needs a way to reach the person", async () => {
    const o = await setup();
    const r1 = await submitForm(o.f.publicId, { name: "No Contact", storeys: "1" }, { ip: ip() });
    expect(!r1.ok && r1.error.message).toMatch(/phone number or email/);
    const r2 = await submitForm(o.f.publicId, { email: "not-an-email", phone: "123" }, { ip: ip() });
    expect(!r2.ok && r2.error.fieldErrors).toMatchObject({ name: ["Required"], email: ["Enter a valid email"], phone: ["Enter a 10-digit phone number"], storeys: ["Required"] });
    expect(await systemDb().select().from(leads).where(eq(leads.organizationId, o.actor.organizationId))).toHaveLength(0);
  });

  it("answers can be matched by question label (for plain HTML forms); bots and floods are stopped", async () => {
    const o = await setup();
    expect((await submitForm(o.f.publicId, { "Your name": "Label Match", Email: "lm@example.com", "How many storeys?": "1" }, { ip: ip() })).ok).toBe(true);
    expect((await submitForm(o.f.publicId, { name: "Bot", email: "b@example.com", storeys: "1", _gotcha: "x" }, { ip: ip() })).ok).toBe(true);
    expect(await systemDb().select().from(formSubmissions).where(eq(formSubmissions.formId, o.f.id))).toHaveLength(1); // bot stored nothing
    const addr = ip();
    const res = [];
    for (let i = 0; i < 6; i++) res.push((await submitForm(o.f.publicId, { name: `P${i}`, email: `p${i}@example.com`, storeys: "1" }, { ip: addr })).ok);
    expect(res.filter(Boolean)).toHaveLength(5);
  });

  it("forms need a contact question and options; switched-off forms take nothing; only managers edit forms", async () => {
    const o = await setup();
    expect((await saveForm(o.actor, { name: "X", fields: [{ id: "n", label: "Name", type: "text", required: true, mapTo: "fullName" }], settings: {} })).ok).toBe(false);
    expect((await saveForm(o.actor, { name: "X", fields: [{ id: "e", label: "Email", type: "email", required: true, mapTo: "email" }, { id: "c", label: "Pick", type: "select", required: false, mapTo: "none" }], settings: {} })).ok).toBe(false);
    const d = await getForm(o.actor, o.f.id);
    await saveForm.orThrow(o.actor, { id: o.f.id, name: d.form.name, fields: d.form.fields, settings: d.form.settings, active: false });
    expect((await submitForm(o.f.publicId, { name: "Late", email: "l@example.com", storeys: "1" }, { ip: ip() })).ok).toBe(false);
    const tech = await addMember(o.actor, "technician", "Tim Tech");
    expect((await saveForm(tech.actor, { name: "Y", fields: d.form.fields, settings: {} })).ok).toBe(false);
    const other = await createOrgWithOwner("Other");
    await expect(getForm(other.actor, o.f.id)).rejects.toThrow(/not found/);
  });

  it("design settings are saved, reach the public form, and bad values are refused", async () => {
    const o = await setup();
    const design = { theme: "dark" as const, background: "transparent", textColor: "#223344", card: "shadow" as const, button: "pill" as const, density: "roomy" as const, textSize: "large" as const };
    const d = await getForm(o.actor, o.f.id);
    await saveForm.orThrow(o.actor, { id: o.f.id, name: d.form.name, fields: d.form.fields, settings: { ...d.form.settings, ...design }, active: true });
    const pub = await getPublicForm(o.f.publicId);
    expect(pub?.settings).toMatchObject(design);
    for (const bad of [{ background: "red" }, { textColor: "blue" }, { card: "neon" }, { button: "square" }, { density: "tiny" }, { textSize: "huge" }]) {
      expect((await saveForm(o.actor, { id: o.f.id, name: d.form.name, fields: d.form.fields, settings: bad as never, active: true })).ok).toBe(false);
    }
  });
});

import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, leadSources, leads } from "@/server/db/schema";
import { aiStart, copyForm, getForm, getPublicForm, landingStart, listForms, saveForm, submitForm } from "@/server/domain/forms";
import { createCustomer, mergeCustomers } from "@/server/domain/customers";
import { convertLead } from "@/server/domain/leads";
import { toolByName } from "@/server/domain/mcp/tools";
import { addMember, createOrgWithOwner } from "../support/factories";

const ip = () => `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const allLeads = (org: string) => systemDb().select({ l: leads, src: leadSources.key }).from(leads).leftJoin(leadSources, eq(leadSources.id, leads.sourceId)).where(eq(leads.organizationId, org));

describe("ad landing pages", () => {
  it("a page made by an AI takes any question, fills what it knows and keeps the rest in its own words", async () => {
    const o = await createOrgWithOwner();
    const f = await saveForm.orThrow(o.actor, aiStart());
    const r = await submitForm(f.publicId, { name: "Gail Moss", phone: "902-555-0140", address: "9 Shore Rd", city: "Souris", postal_code: "c0a 2b0", services: ["Roof wash", "Gutters"], "How many storeys?": "2", colours: ["Red", "White"], heard_about: "A friend or neighbour", marketingConsent: "on", _page: "x" }, { ip: ip(), pageUrl: "https://ross.test/spring" });
    expect(r.ok).toBe(true);
    const [{ l, src }] = await allLeads(o.organizationId);
    expect(l).toMatchObject({ firstName: "Gail", lastName: "Moss", phone: "902-555-0140", addressLine1: "9 Shore Rd", city: "Souris", postalCode: "C0A 2B0", servicesInterested: ["Roof wash", "Gutters"], heardAbout: "A friend or neighbour" });
    expect(l.message).toBe("Form: Page made by my AI\nHow many storeys?: 2\nColours: Red, White");
    expect(l.marketingConsentAt).not.toBeNull();
    expect(src).toBe("referral");
    const d = await getForm(o.actor, f.id);
    expect(d.submissions[0].s.data).toMatchObject({ "How many storeys?": "2", heard_about: "A friend or neighbour" });
  });

  it("still needs a way to reach them, stops bots, and never loses a lead over a long answer", async () => {
    const o = await createOrgWithOwner();
    const f = await saveForm.orThrow(o.actor, aiStart());
    const no = await submitForm(f.publicId, { name: "No Contact", "Any pets?": "Yes" }, { ip: ip() });
    expect(!no.ok && no.error.message).toMatch(/phone number or email/);
    expect((await submitForm(f.publicId, { phone: "902-555-0140", _gotcha: "x" }, { ip: ip() })).ok).toBe(true);
    expect(await allLeads(o.organizationId)).toHaveLength(0);
    const town = "just past the second bridge ".repeat(5).trim();
    expect((await submitForm(f.publicId, { email: "long@example.com", name: "x".repeat(300), city: town, "Tell us": "y".repeat(9000) }, { ip: ip() })).ok).toBe(true);
    const [{ l }] = await allLeads(o.organizationId);
    expect(l.city).toBeNull();
    expect(l.message).toContain(`Town: ${town}`);
    expect(l.message!.length).toBeLessThanOrEqual(5000);
  });

  it("an ordinary form doesn't take questions it never asked", async () => {
    const o = await createOrgWithOwner();
    const f = await saveForm.orThrow(o.actor, await landingStart(o.actor));
    await submitForm(f.publicId, { name: "Pat", phone: "902-555-0141", sneaky: "hello" }, { ip: ip() });
    const [{ l, src }] = await allLeads(o.organizationId);
    expect(l.message).toBe("Form: Ad landing page");
    expect(l.heardAbout).toBeNull();
    expect(src).toBe("website");
  });

  it("an ad click or a source the owner chose beats their own answer, which is kept either way", async () => {
    const o = await createOrgWithOwner();
    const start = await landingStart(o.actor);
    const f = await saveForm.orThrow(o.actor, start);
    const mine = await saveForm.orThrow(o.actor, { ...start, settings: { ...start.settings, sourceKey: "qr" } });
    await submitForm(f.publicId, { name: "Ad", phone: "902-555-0142", heard_about: "Google" }, { ip: ip(), pageUrl: "https://ross.test/?fbclid=1" });
    await submitForm(mine.publicId, { name: "Card", phone: "902-555-0143", heard_about: "Google" }, { ip: ip() });
    await submitForm(f.publicId, { name: "Plain", phone: "902-555-0144", heard_about: "Google" }, { ip: ip() });
    const by = Object.fromEntries((await allLeads(o.organizationId)).map((x) => [x.l.firstName, [x.src, x.l.heardAbout]]));
    expect(by).toEqual({ Ad: ["facebook", "Google"], Card: ["qr", "Google"], Plain: ["google", "Google"] });
  });

  it("the answer follows them to the customer, the first one stays, and a merge keeps it", async () => {
    const o = await createOrgWithOwner();
    const f = await saveForm.orThrow(o.actor, aiStart());
    const heard = async (id: string) => (await systemDb().select({ h: customers.heardAbout }).from(customers).where(eq(customers.id, id)))[0].h;
    const lead = async (name: string, heard_about?: string) => {
      const r = await submitForm(f.publicId, { name, phone: "902-555-0145", heard_about }, { ip: ip() });
      if (!r.ok) throw new Error(r.error.message);
      return r.data.leadId!;
    };
    const made = await convertLead.orThrow(o.actor, { id: await lead("New Person", "Saw your truck or a sign"), existingCustomerId: null });
    expect(await heard(made.customerId)).toBe("Saw your truck or a sign");
    await convertLead.orThrow(o.actor, { id: await lead("New Person", "Google"), existingCustomerId: made.customerId });
    expect(await heard(made.customerId)).toBe("Saw your truck or a sign");
    const old = await createCustomer.orThrow(o.actor, { firstName: "Old" });
    await convertLead.orThrow(o.actor, { id: await lead("Skipped"), existingCustomerId: old.id });
    expect(await heard(old.id)).toBeNull();
    await mergeCustomers.orThrow(o.actor, { targetId: old.id, sourceId: made.customerId });
    expect(await heard(old.id)).toBe("Saw your truck or a sign");
  });

  it("offers are checked and copied to a page of their own; other businesses and crew can't", async () => {
    const o = await createOrgWithOwner();
    const start = await landingStart(o.actor);
    const offer = { headline: "$75 off", detail: "In May", points: ["Windows", " "], terms: "", image: "https://ross.test/a.jpg", imageAlt: "A house", showPhone: true };
    const f = await saveForm.orThrow(o.actor, { ...start, settings: { ...start.settings, offer } });
    expect((await getPublicForm(f.publicId))?.settings.offer).toMatchObject({ headline: "$75 off", points: ["Windows"] });
    expect((await saveForm(o.actor, { ...start, settings: { ...start.settings, offer: { ...offer, image: "javascript:alert(1)" } } })).ok).toBe(false);
    const c = await copyForm.orThrow(o.actor, { id: f.id });
    const rows = await listForms(o.actor);
    expect(rows.map((r) => r.f.name)).toEqual(["Ad landing page", "Ad landing page (copy)"]);
    expect(rows[1].f.publicId).not.toBe(f.publicId);
    expect(rows[1].f.id).toBe(c.id);
    const other = await createOrgWithOwner("Other");
    expect((await copyForm(other.actor, { id: f.id })).ok).toBe(false);
    const tech = await addMember(o.actor, "technician", "Tim Tech");
    expect((await copyForm(tech.actor, { id: f.id })).ok).toBe(false);
  });

  it("a connected AI can read the instructions of live pages, and only this business's", async () => {
    const o = await createOrgWithOwner();
    const tool = toolByName("get_ad_page_instructions")!;
    const run = async () => (await tool.run(o.actor, {} as never)) as { pages: { name: string; instructions: string }[] };
    expect((await run()).pages).toEqual([]);
    const other = await createOrgWithOwner("Other");
    await saveForm.orThrow(other.actor, aiStart());
    const start = aiStart();
    const f = await saveForm.orThrow(o.actor, { ...start, settings: { ...start.settings, brief: "Gutters for $99" } });
    const { pages } = await run();
    expect(pages).toHaveLength(1);
    expect(pages[0].instructions).toContain(`/api/forms/${f.publicId}`);
    expect(pages[0].instructions).toContain("Gutters for $99");
  });
});

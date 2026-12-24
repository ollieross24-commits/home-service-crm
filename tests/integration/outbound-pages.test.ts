import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { notifications, organizations, outboundImages, outboundProspects, outboundSubmissions, outboundWorkflowRuns } from "@/server/db/schema";
import { addPageImage, addProspect, copyPage, countView, deletePage, listPages, mergeProspects, pageDetail, pageImage, prospectDetail, publicPage, saveBookingType, saveField, savePage, saveWorkflow, setPageLive, submitPage, switchWorkflow } from "@/server/domain/outbound";
import { processEvents } from "@/server/events/processor";
import { DEFAULT_STYLE, newBlock, newField, startForm, type Block, type PageForm } from "@/lib/landing-pages";
import { OFFICE_HOURS } from "@/lib/booking-slots";
import { createAgency } from "../support/agency";
import { createOrgWithOwner } from "../support/factories";

const rnd = () => Math.random().toString(36).slice(2, 8);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const form = (o: Partial<PageForm> = {}) => startForm("Acme", { fields: [newField("name", "name1"), newField("email", "mail1"), newField("phone", "phon1"), { ...newField("text", "trks1"), label: "How many trucks?", saveTo: "trucks" }], ...o });
const heroForm = { ...newBlock("hero", "hero1"), heading: "Hello", side: "form" } as Block;

async function setup() {
  const a = await createAgency(`Pages ${rnd()}`);
  const make = async (o: Partial<Parameters<typeof savePage.orThrow>[1]> = {}, live = true) => {
    const p = await savePage.orThrow(a.actor, { kind: "page", name: "Free review", blocks: [heroForm], form: form(), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "", ...o });
    if (live) await setPageLive.orThrow(a.actor, { id: p.id, live: true });
    return p;
  };
  return { ...a, make };
}
const row = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];

describe("follow-up questions", () => {
  it("counts only what this person was asked, whatever is sent", async () => {
    const s = await setup();
    await saveField.orThrow(s.actor, { label: "Budget", type: "text", options: [] });
    const fields = [
      { ...newField("choice", "ads01"), label: "Ads now?", options: ["Yes", "No"], required: true },
      { ...newField("text", "much1"), label: "How much?", required: true, saveTo: "budget", showIf: { id: "ads01", is: ["Yes"] } },
      { ...newField("website", "site1"), required: true, showIf: { id: "ads01", is: ["Yes"] } },
      { ...newField("email", "mail1"), step: true },
    ];
    const p = await s.make({ form: form({ fields }) });
    await expect(submitPage(p.slug, { answers: { ads01: "Yes", mail1: "a@x.test" } })).rejects.toMatchObject({ fieldErrors: { much1: [expect.any(String)], site1: [expect.any(String)] } });
    const email = `no${rnd()}@x.test`;
    await submitPage(p.slug, { answers: { ads01: "No", much1: "sneaked in", site1: "sneaked.example.com", mail1: email } });
    const [r] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.email, email));
    expect(r).toMatchObject({ website: null, custom: {} });
    expect(JSON.stringify((await pageDetail(s.actor, p.id)).people)).not.toContain("sneaked");
    // A web address a stranger typed isn't kept where your messages pick up words from. It's still in the answers.
    const typed = `yes${rnd()}@x.test`;
    await submitPage(p.slug, { answers: { ads01: "Yes", much1: "500 https://bad.example/pay\nnow", site1: "ok.example.com", mail1: typed } });
    const [t] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.email, typed));
    expect(t.custom).toEqual({ budget: "500 now" });
    expect(JSON.stringify((await pageDetail(s.actor, p.id)).people)).toContain("bad.example");
    const live = (await publicPage(p.slug))!;
    // Which of your own fields an answer goes to is nobody else's business.
    expect(JSON.stringify(live)).not.toContain("budget");
    expect(live.form.fields.map((f) => [f.id, !!f.step, f.showIf?.is ?? null])).toEqual([["ads01", false, null], ["much1", false, ["Yes"]], ["site1", false, ["Yes"]], ["mail1", true, null]]);
  });
});

describe("pages", () => {
  it("nobody sees one until it's live, and going live needs it finished", async () => {
    const s = await setup();
    const p = await s.make({ blocks: [{ ...heroForm, heading: "" } as Block] }, false);
    expect(await publicPage(p.slug)).toBeNull();
    await expect(submitPage(p.slug, { answers: {} })).rejects.toThrow(/not found/i);
    await expect(setPageLive.orThrow(s.actor, { id: p.id, live: true })).rejects.toThrow(/write a headline/);
    const q = await s.make();
    expect((await publicPage(q.slug))?.org.name).toMatch(/^Pages/);
    await expect(savePage.orThrow(s.actor, { id: q.id, kind: "page", name: "x", blocks: [], form: form(), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" })).rejects.toThrow(/Add something/);
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, s.organizationId));
    expect(await publicPage(q.slug)).toBeNull();
  });

  it("keeps addresses unique across businesses", async () => {
    const [a, b] = [await setup(), await setup()];
    const slug = `win-more-${rnd()}`;
    expect((await a.make({ slug })).slug).toBe(slug);
    await expect(b.make({ slug })).rejects.toThrow(/taken/);
    expect((await copyPage.orThrow(a.actor, { id: (await listPages(a.actor))[0].id })).id).toBeTruthy();
    expect((await listPages(a.actor)).map((p) => p.live)).toEqual([true, false]);
  });

  it("turns an answer into a prospect with a source, consent, tag, owner and alert", async () => {
    const s = await setup();
    await saveField.orThrow(s.actor, { label: "Trucks", type: "number", options: [] });
    const p = await s.make({ tag: "web lead", name: "Free review" });
    const r = await submitPage(p.slug, { answers: { name1: "Gail Guest", mail1: `Gail.${rnd()}@X.test`, phon1: "(902) 555-0111", trks1: "4" }, agreed: true, timezone: "America/Halifax", from: { source: "facebook", campaign: "<b>spring</b>" } });
    expect(r).toEqual({ thanks: { title: "Thanks, we got it", body: expect.any(String) } });
    const { people, sentIn } = await pageDetail(s.actor, p.id);
    expect(sentIn).toBe(1);
    expect(people[0]).toMatchObject({ isNew: true, from: { source: "facebook" } });
    expect(JSON.stringify(people[0].from)).not.toContain("<");
    const x = await row(people[0].prospectId!);
    expect(x).toMatchObject({ contactName: "Gail Guest", phone: "9025550111", consentBasis: "express", source: "Page: Free review", tags: ["web lead"], ownerId: s.actor.userId, custom: { trucks: 4 }, timezone: "America/Halifax" });
    expect(x.consentNote).toContain("Email and text me about");
    expect((await prospectDetail(s.actor, x.id)).timeline.some((t) => t.title === "Filled in Free review" && t.body?.includes("How many trucks?: 4"))).toBe(true);
    expect(await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.organizationId), eq(notifications.type, "outbound.form")))).toHaveLength(1);
  });

  it("without the tick it's only an inquiry", async () => {
    const s = await setup();
    const p = await s.make();
    await submitPage(p.slug, { answers: { name1: "Al", mail1: `al.${rnd()}@x.test` } });
    expect((await row((await pageDetail(s.actor, p.id)).people[0].prospectId!)).consentBasis).toBe("inquiry");
  });

  it("never lets a stranger change or see somebody's record by typing their email", async () => {
    const s = await setup();
    const { id: type } = await saveBookingType.orThrow(s.actor, { name: "Intro", description: "", minutes: 15, stepMinutes: 15, how: "phone", place: "", hostIds: [s.actor.userId!], hours: OFFICE_HOURS, bufferMinutes: 0, noticeHours: 1, horizonDays: 30, dailyMax: null, questions: [], reminders: [], active: true } as never);
    const p = await s.make({ form: form({ after: "book", bookingId: type }) });
    const email = `dana.${rnd()}@x.test`;
    const known = await addProspect.orThrow(s.actor, { company: "Harbour Roofing", contactName: "Dana Smith", email, phone: "9025550144" } as never);
    const r = (await submitPage(p.slug, { answers: { name1: "Mallory", mail1: email, phon1: "9025559999" } })) as { go: string };
    expect(r.go).toMatch(/^\/b\/intro-/);
    expect(r.go).not.toContain("?p=");
    expect(await row(known.id)).toMatchObject({ contactName: "Dana Smith", phone: "9025550144", company: "Harbour Roofing" });
    const fresh = (await submitPage(p.slug, { answers: { name1: "New One", mail1: `n.${rnd()}@x.test` } })) as { go: string };
    expect(fresh.go).toContain("?p=");
  });

  it("checks answers again on the server and only asks what the page asks", async () => {
    const s = await setup();
    const p = await s.make();
    await expect(submitPage(p.slug, { answers: { name1: "x", mail1: "nope", extra: "y" } })).rejects.toMatchObject({ fieldErrors: { mail1: [expect.stringMatching(/full email/)] } });
    expect(await systemDb().select().from(outboundSubmissions).where(eq(outboundSubmissions.pageId, p.id))).toHaveLength(0);
    const noForm = await s.make({ blocks: [{ ...heroForm, side: "none" } as Block] });
    await expect(submitPage(noForm.slug, { answers: { name1: "x", mail1: "a@b.test" } })).rejects.toThrow(/not found/i);
  });

  it("starts a workflow that waits for that form", async () => {
    const s = await setup();
    const [p, other] = [await s.make(), await s.make()];
    const w = await saveWorkflow.orThrow(s.actor, { name: "New lead", trigger: { type: "form", value: p.id, rules: [] }, steps: [{ id: "note1", type: "note", body: "hi" }], again: false, stopOnReply: true, stopOnBooked: true });
    await switchWorkflow.orThrow(s.actor, { id: w.id, on: true });
    await submitPage(other.slug, { answers: { name1: "A", mail1: `a.${rnd()}@x.test` } });
    await submitPage(p.slug, { answers: { name1: "B", mail1: `b.${rnd()}@x.test` } });
    await processEvents();
    const runs = await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w.id));
    expect(runs).toHaveLength(1);
    expect((await row(runs[0].prospectId)).contactName).toBe("B");
  });

  it("counts visits, keeps answers through a merge, and forgets them with the page", async () => {
    const s = await setup();
    const p = await s.make();
    await Promise.all([1, 2, 3].map(() => countView(p.id, s.organizationId, "America/Halifax")));
    for (const n of ["a", "b"]) await submitPage(p.slug, { answers: { name1: n, mail1: `${n}.${rnd()}@x.test` } });
    const d = await pageDetail(s.actor, p.id);
    expect([d.views, d.sentIn]).toEqual([3, 2]);
    await mergeProspects.orThrow(s.actor, { keepId: d.people[0].prospectId!, dropId: d.people[1].prospectId! });
    expect((await pageDetail(s.actor, p.id)).people).toHaveLength(2);
    await deletePage.orThrow(s.actor, { id: p.id });
    expect(await row(d.people[0].prospectId!)).toBeTruthy();
  });
});

describe("pictures and other people's things", () => {
  it("takes only real pictures", async () => {
    const s = await setup();
    const { id } = await addPageImage.orThrow(s.actor, { dataUrl: PNG });
    expect((await pageImage(id))?.type).toBe("image/png");
    for (const bad of ["data:image/svg+xml;base64,PHN2Zz4=", `data:image/png;base64,${Buffer.from("<html>").toString("base64")}`, "https://a.test/x.png"]) await expect(addPageImage.orThrow(s.actor, { dataUrl: bad })).rejects.toThrow(/picture/);
  });

  it("clears out pictures no page uses, after a day", async () => {
    const s = await setup();
    const used = await addPageImage.orThrow(s.actor, { dataUrl: PNG });
    const loose = await addPageImage.orThrow(s.actor, { dataUrl: PNG });
    await s.make({ blocks: [{ ...heroForm, side: "image", image: used.id } as Block] });
    await systemDb().update(outboundImages).set({ createdAt: new Date(Date.now() - 2 * 86400_000) }).where(eq(outboundImages.organizationId, s.organizationId));
    await addPageImage.orThrow(s.actor, { dataUrl: PNG });
    expect(await pageImage(used.id)).toBeTruthy();
    expect(await pageImage(loose.id)).toBeNull();
  });

  it("can't use or touch another business's things", async () => {
    const [a, b] = [await setup(), await setup()];
    const p = await a.make();
    const { id: img } = await addPageImage.orThrow(a.actor, { dataUrl: PNG });
    await expect(b.make({ blocks: [{ ...heroForm, side: "image", image: img } as Block] })).rejects.toThrow(/Picture/);
    await expect(b.make({ form: form({ after: "page", nextPageId: p.id }) })).rejects.toThrow(/Next page/);
    for (const f of [() => pageDetail(b.actor, p.id), () => setPageLive.orThrow(b.actor, { id: p.id, live: false }), () => deletePage.orThrow(b.actor, { id: p.id })]) await expect(f()).rejects.toThrow(/not found/i);
    const plain = await createOrgWithOwner(`Plumber ${rnd()}`);
    await expect(listPages(plain.actor)).rejects.toThrow(/not found/i);
  });
});

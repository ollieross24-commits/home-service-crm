import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { notifications, organizations, outboundProspects, outboundSiteChecks, outboundWorkflowRuns } from "@/server/db/schema";
import { addProspect, checkSite, processDueRuns, prospectDetail, saveBookingType, savePage, saveWorkflow, setPageLive, setTags, submitPage, switchWorkflow } from "@/server/domain/outbound";
import { publicReport, reportLink, reportOpened, reportPoints } from "@/server/domain/outbound/site-checks";
import type { Tx } from "@/server/db/client";
import { processEvents } from "@/server/events/processor";
import { setSiteOpenerForTests, type SiteAnswer } from "@/server/integrations/site-fetch";
import { DEFAULT_STYLE, TEMPLATES } from "@/lib/landing-pages";
import { newStep, type Step, type Trigger } from "@/lib/outbound-workflows";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const rnd = () => Math.random().toString(36).slice(2, 9);
type Actor = Parameters<typeof addProspect.orThrow>[0];
let opened: string[] = [];
let answer: (url: string) => SiteAnswer;
beforeEach(() => {
  opened = [];
  answer = (url) => ({ ok: true, page: { html: `<title>Guest Roofing in Halifax</title><p>${"We fix roofs all year round. ".repeat(20)}</p>`, url: `https://${url.replace(/^https?:\/\//, "")}`, ms: 300, header: null } });
  setSiteOpenerForTests(async (url) => (opened.push(url), answer(url)));
});
afterEach(() => setSiteOpenerForTests(null));

const db = () => systemDb() as unknown as Tx;
const add = async (actor: Actor, v: Record<string, unknown> = {}) => (await addProspect.orThrow(actor, { company: "Guest Roofing", contactName: "Gail Guest", email: `g${rnd()}@x.test`, ...v } as never)).id;
const who = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
const linkFor = async (id: string) => reportLink(db(), await who(id));
const token = (link: string) => link.split("/").pop()!;
const checksOf = (id: string) => systemDb().select().from(outboundSiteChecks).where(eq(outboundSiteChecks.prospectId, id));
const flow = async (actor: Actor, trigger: Partial<Trigger>, steps: Step[]) => {
  const { id } = await saveWorkflow.orThrow(actor, { name: "Audit", trigger: { type: "manual", value: "", rules: [], ...trigger }, steps, again: false, stopOnReply: true, stopOnBooked: true });
  await switchWorkflow.orThrow(actor, { id, on: true });
  return id;
};
const runOf = async (w: string) => (await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w)))[0];

describe("checking a prospect's website", () => {
  it("saves what it found, fills in a missing address and gives a page to send", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const id = await add(a.actor);
    await expect(checkSite(a.actor, { prospectId: id })).rejects.toThrow(/Add their website/);
    await expect(checkSite(a.actor, { prospectId: id, url: "http://169.254.169.254/" })).rejects.toThrow(/isn't a website/);
    expect(opened).toEqual([]);
    expect(await checkSite(a.actor, { prospectId: id, url: "guest.example.com" })).toMatchObject({ problem: null });
    const d = await prospectDetail(a.actor, id);
    expect(d.prospect.website).toBe("guest.example.com");
    expect(d.report).toMatchObject({ opens: 0, openedAt: null, link: expect.stringMatching(/\/p\/report\/[\w-]+\.[\w-]+$/) });
    expect(d.timeline.some((t) => /^Website checked: \d+ of \d+ in place$/.test(t.title))).toBe(true);
    expect((await reportPoints(db(), a.organizationId, [await who(id)])).get(id)).toHaveLength(3);
    const seen = await publicReport(token(d.report!.link!));
    expect(seen).toMatchObject({ host: "guest.example.com", org: { name: expect.stringMatching(/^Site/) }, book: null });
    expect(JSON.stringify(seen)).not.toMatch(/Gail|x\.test/);
  });

  it("keeps the last good report to send when the site is down later", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const id = await add(a.actor, { website: "guest.example.com" });
    await checkSite(a.actor, { prospectId: id });
    const link = await linkFor(id);
    answer = () => ({ ok: false, why: "The site didn't answer." });
    expect(await checkSite(a.actor, { prospectId: id })).toMatchObject({ problem: "The site didn't answer." });
    expect((await prospectDetail(a.actor, id)).report).toMatchObject({ link, result: expect.any(Object), problem: "The site didn't answer." });
    expect(await linkFor(id)).toBe(link);
    for (let i = 0; i < 11; i++) await checkSite(a.actor, { prospectId: id });
    // The report they may already have been sent still opens, and only the last failure is kept.
    expect(await checksOf(id)).toHaveLength(2);
    expect(await publicReport(token(link!))).not.toBeNull();
  });

  it("doesn't use a report on an address that has been corrected since", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const id = await add(a.actor, { website: "https://www.wrong.example.com/home" });
    await checkSite(a.actor, { prospectId: id, url: "other.example.com" });
    expect(opened).toEqual(["https://www.wrong.example.com/home"]);
    expect(await linkFor(id)).not.toBeNull();
    await systemDb().update(outboundProspects).set({ website: "right.example.com" }).where(eq(outboundProspects.id, id));
    expect(await linkFor(id)).toBeNull();
    expect((await prospectDetail(a.actor, id)).report).toBeNull();
  });

  it("says so when their website is only a profile somewhere, or leads to one", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const id = await add(a.actor, { website: "https://m.facebook.com/guestroofing" });
    expect(await checkSite(a.actor, { prospectId: id })).toMatchObject({ problem: "That's a Facebook page, not a website of their own." });
    expect(opened).toEqual([]);
    answer = () => ({ ok: true, page: { html: "<title>Facebook</title>", url: "https://www.facebook.com/x", ms: 1, header: null } });
    expect(await checkSite(a.actor, { prospectId: await add(a.actor, { website: "leads.example.com" }) })).toMatchObject({ problem: expect.stringMatching(/Facebook/) });
  });

  it("tells the owner the first time it's opened, and starts a workflow once", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const w = await flow(a.actor, { type: "report" }, [{ ...newStep("note"), body: "Opened" } as Step]);
    const id = await add(a.actor, { website: "guest.example.com" });
    await checkSite(a.actor, { prospectId: id });
    const t = token((await linkFor(id))!);
    await Promise.all([reportOpened(t), reportOpened(t), reportOpened(t)]);
    await reportOpened(`${t.slice(0, -1)}${t.endsWith("A") ? "B" : "A"}`);
    await processEvents();
    expect((await checksOf(id))[0]).toMatchObject({ opens: 3, openedAt: expect.any(Date) });
    expect((await systemDb().select().from(notifications).where(eq(notifications.organizationId, a.organizationId))).filter((n) => /reading their website report/.test(n.title))).toHaveLength(1);
    expect((await runOf(w)).log.length).toBeGreaterThan(0);
  });

  it("shows nothing once the business is suspended or for a made-up link", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const id = await add(a.actor, { website: "guest.example.com" });
    await checkSite(a.actor, { prospectId: id });
    const t = token((await linkFor(id))!);
    expect(await publicReport("nope")).toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, a.organizationId));
    expect(await publicReport(t)).toBeNull();
  });

  it("is only for this business, and for people who may edit prospects", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const id = await add(a.actor, { website: "guest.example.com" });
    const b = await createAgency(`Other ${rnd()}`);
    await expect(checkSite(b.actor, { prospectId: id })).rejects.toThrow(/not found/i);
    const { actor: tech } = await addMember(a.actor, "technician", "Tess Tech");
    await expect(checkSite(tech, { prospectId: id })).rejects.toThrow();
    const c = await createOrgWithOwner(`Plain ${rnd()}`);
    await expect(checkSite(c.actor, { prospectId: id })).rejects.toThrow();
    expect((await reportPoints(db(), b.organizationId, [await who(id)])).size).toBe(0);
    expect(opened).toEqual([]);
  });
});

describe("in a workflow", () => {
  const steps = () => [newStep("report"), { ...newStep("note"), body: "Next" } as Step];
  it("checks the site, then carries on, and uses a recent report again", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const w = await flow(a.actor, { type: "tag", value: "audit" }, steps());
    const id = await add(a.actor, { website: "guest.example.com" });
    await setTags.orThrow(a.actor, { id, add: ["audit"] });
    await processEvents();
    // Events for every business wait in one line, so nothing slow may happen there.
    expect(opened).toHaveLength(0);
    await Promise.all([processDueRuns(), processDueRuns()]);
    expect(opened).toHaveLength(1);
    expect(await runOf(w)).toMatchObject({ status: "done" });
    expect((await runOf(w)).log.map((l) => l.text)).toContain("Website report ready");
    const w2 = await flow(a.actor, { type: "tag", value: "again" }, steps());
    await setTags.orThrow(a.actor, { id, add: ["again"] });
    await processEvents();
    expect(await runOf(w2)).toMatchObject({ status: "done" });
    expect(opened).toHaveLength(1);
  });

  it("carries on when there's no website or it can't be opened", async () => {
    const a = await createAgency(`Site ${rnd()}`);
    answer = () => ({ ok: false, why: "The site didn't answer." });
    const w = await flow(a.actor, { type: "tag", value: "audit" }, steps());
    for (const website of [undefined, "down.example.com"]) await setTags.orThrow(a.actor, { id: await add(a.actor, { website }), add: ["audit"] });
    await processEvents();
    await processDueRuns();
    const runs = await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w));
    expect(runs.map((r) => r.status)).toEqual(["done", "done"]);
    expect(runs.flatMap((r) => r.log.map((l) => l.text))).toEqual(expect.arrayContaining(["No website to check", "Their website couldn't be checked"]));
  });
});

describe("asked for on a landing page", () => {
  const setup = async () => {
    const a = await createAgency(`Site ${rnd()}`);
    const d = TEMPLATES.find((t) => t.key === "report")!.make({ name: "Site", phone: null } as never);
    const p = await savePage.orThrow(a.actor, { kind: "page", ...d, style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" } as never);
    await setPageLive.orThrow(a.actor, { id: p.id, live: true });
    const q = (kind: string) => d.form.fields.find((f) => f.kind === kind)!.id;
    const send = (email: string, site: string) => submitPage(p.slug, { answers: { [q("website")]: site, [q("name")]: "Vic Visitor", [q("email")]: email } });
    return { ...a, send };
  };

  it("takes the visitor to their report", async () => {
    const s = await setup();
    await saveBookingType.orThrow(s.actor, { name: "Intro call" } as never).catch(() => null);
    const email = `v${rnd()}@x.test`;
    const r = (await s.send(email, `v${rnd()}.example.com`)) as { go: string };
    expect(r.go).toMatch(/^\/p\/report\//);
    const [p] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.email, email));
    expect((await prospectDetail(s.actor, p.id)).report?.link).toContain(r.go);
  });

  it("someone typing another person's email can't change what that person is sent", async () => {
    const s = await setup();
    const email = `real${rnd()}@x.test`;
    const id = await add(s.actor, { email, website: "real.example.com" });
    const r = (await s.send(email, `other${rnd()}.example.com`)) as { go: string };
    expect(r.go).toMatch(/^\/p\/report\//);
    expect((await prospectDetail(s.actor, id)).report).toBeNull();
    expect(await linkFor(id)).toBeNull();
    await reportOpened(token(r.go));
    expect((await prospectDetail(s.actor, id)).timeline.some((t) => t.title === "Opened their website report")).toBe(false);
  });

  it("never tells a visitor what's on record about somebody else", async () => {
    const s = await setup();
    const email = `real${rnd()}@x.test`;
    await add(s.actor, { email, city: "Summerside" });
    const mine = (await s.send(`v${rnd()}@x.test`, `v${rnd()}.example.com`)) as { go: string };
    const theirs = (await s.send(email, `v${rnd()}.example.com`)) as { go: string };
    const seen = await publicReport(token(theirs.go));
    expect(JSON.stringify(seen)).not.toContain("Summerside");
    expect(Object.keys(seen!.result!.results)).toEqual(Object.keys((await publicReport(token(mine.go)))!.result!.results));
  });

  it("asking again and again can't push out the report that was sent", async () => {
    const s = await setup();
    const email = `real${rnd()}@x.test`;
    const id = await add(s.actor, { email, website: "real.example.com" });
    await checkSite(s.actor, { prospectId: id });
    const link = await linkFor(id);
    for (let i = 0; i < 12; i++) await s.send(email, `other${rnd()}.example.com`);
    expect(await linkFor(id)).toBe(link);
    expect(await publicReport(token(link!))).not.toBeNull();
    expect(await checksOf(id)).toHaveLength(11);
  });

  it("says thanks instead when the site can't be opened, or was asked for too often", async () => {
    const s = await setup();
    answer = () => ({ ok: false, why: "The site didn't answer." });
    expect(await s.send(`v${rnd()}@x.test`, "down.example.com")).toMatchObject({ thanks: { title: "Thanks, we got it" } });
    opened = [];
    const site = `busy${rnd()}.example.com`;
    for (let i = 0; i < 12; i++) await s.send(`v${rnd()}@x.test`, site).catch(() => null);
    expect(opened.length).toBeLessThanOrEqual(10);
  });
});

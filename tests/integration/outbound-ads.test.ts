import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { auditLogs, organizations, outboundActivity, outboundAdClicks, outboundAdResults, outboundAdSetups, outboundDeals, outboundOrders, outboundPayRequests, outboundProspects } from "@/server/db/schema";
import { addProspect, adResults, adsFile, adsPassword, bookPublic, clearAdClicks, connectMeta, createDeal, deleteApp, disconnectMeta, mergeProspects, moveDeal, noteAdResult, publicSlots, saveAdGoals, saveApp, saveBookingType, savePage, sendAdResults, setPageLive, submitPage, testMeta } from "@/server/domain/outbound";
import { joinCourse } from "@/server/domain/courses/learn";
import { saveCourse, setCourseLive } from "@/server/domain/courses";
import { processEvents } from "@/server/events/processor";
import { setMetaSenderForTests, type MetaResult } from "@/server/integrations/meta";
import { GET } from "@/app/api/ad-results/google.csv/route";
import { FIRST_GOALS } from "@/lib/ad-clicks";
import { OFFICE_HOURS } from "@/lib/booking-slots";
import { newLesson, newSection } from "@/lib/courses";
import { DEFAULT_STYLE, newBlock, newField, startForm, type Block } from "@/lib/landing-pages";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const agent = vi.hoisted(() => ({ is: "Mozilla/5.0 Test" as string | null, ip: "192.0.2.1" }));
vi.mock("@/server/security/rate-limit", async (orig) => ({ ...(await orig<object>()), userAgent: async () => agent.is, clientIp: async () => agent.ip }));

const DAY = 86_400_000;
const rnd = () => Math.random().toString(36).slice(2, 10);
const click = (kind: "gclid" | "gbraid" | "fbclid" = "gclid", ago = 0) => ({ kind, id: `Click-${rnd()}${rnd()}`, at: Date.now() - ago });
const TOKEN = "EAAB".padEnd(120, "x");

const sent: { dataset: string; token: string; events: Record<string, never>[]; code?: string }[] = [];
let answer: MetaResult = { ok: true };
beforeEach(() => {
  sent.length = 0;
  answer = { ok: true };
  agent.is = "Mozilla/5.0 Test";
  agent.ip = `192.0.2.${Math.ceil(Math.random() * 250)}-${rnd()}`;
  setMetaSenderForTests(async (dataset, token, events, code) => (sent.push({ dataset, token, events: events as never, code }), answer));
});
afterEach(() => setMetaSenderForTests(null));

async function setup() {
  const a = await createAgency(`Ads ${rnd()}`);
  const page = async (pixelId = "") => {
    const form = startForm("Acme", { fields: [newField("name", "name1"), newField("email", "mail1")] });
    const p = await savePage.orThrow(a.actor, { kind: "page", name: "Free review", blocks: [{ ...newBlock("hero", "hero1"), heading: "Hello", side: "form" } as Block], form, style: DEFAULT_STYLE, listed: false, description: "", pixelId, tag: "", listId: "", ownerId: "" });
    await setPageLive.orThrow(a.actor, { id: p.id, live: true });
    return p.slug;
  };
  const slug = await page();
  const lead = async (c: unknown, email = `v${rnd()}@x.test`, at = slug) => {
    await submitPage(at, { answers: { name1: "Vera Visitor", mail1: email }, click: c });
    return (await systemDb().select().from(outboundProspects).where(and(eq(outboundProspects.organizationId, a.organizationId), eq(outboundProspects.email, email))))[0];
  };
  const win = async (prospectId: string, setupFee = "500", monthly = "300") => {
    const { id } = await createDeal.orThrow(a.actor, { prospectId, setupFee, monthly, name: "", pipelineId: "", stageId: "", expectedClose: "", ownerId: "" });
    await moveDeal.orThrow(a.actor, { id, status: "won" });
    await processEvents();
    return id;
  };
  const results = () => systemDb().select().from(outboundAdResults).where(eq(outboundAdResults.organizationId, a.organizationId)).orderBy(outboundAdResults.happenedAt);
  const clicks = () => systemDb().select().from(outboundAdClicks).where(eq(outboundAdClicks.organizationId, a.organizationId));
  const file = async () => {
    const { user, password } = await adsPassword.orThrow(a.actor, {});
    return (await adsFile(user, password))!.slice(1);
  };
  return { ...a, page, slug, lead, win, results, clicks, file };
}

describe("remembering the ad", () => {
  it("keeps the click with a form, once, and ignores anything that isn't one", async () => {
    const s = await setup();
    const c = click();
    const p = await s.lead(c);
    await s.lead(c, p.email!);
    expect(await s.clicks()).toMatchObject([{ prospectId: p.id, kind: "gclid", clickId: c.id, page: expect.stringMatching(new RegExp(`/l/${s.slug}$`)), agent: null }]);
    expect(await s.results()).toMatchObject([{ goal: "lead", site: "google", valueCents: null }]);
    const log = await systemDb().select().from(outboundActivity).where(and(eq(outboundActivity.prospectId, p.id), eq(outboundActivity.kind, "click")));
    expect(log.map((l) => l.title)).toEqual(["Came from Google ads"]);
    for (const bad of ["x", { kind: "gclid", id: "=cmd|calc!A1", at: Date.now() }, { kind: "gclid", id: "old-click-12345", at: Date.now() - 91 * DAY }, null]) await s.lead(bad);
    expect(await s.clicks()).toHaveLength(1);
  });

  it("also works for a booking and a course", async () => {
    const s = await setup();
    const { slug } = await saveBookingType.orThrow(s.actor, { name: "Intro", minutes: 30, how: "phone", hostIds: [s.owner.id], hours: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]])) as typeof OFFICE_HOURS, noticeHours: 1, reminders: [] } as never);
    const at = (await publicSlots(slug, new Date().toISOString(), new Date(Date.now() + 9 * DAY).toISOString())).at(-1)!;
    await bookPublic(slug, { at, timezone: "America/Toronto", name: "Gail Guest", company: "Gail's", email: `g${rnd()}@x.test`, phone: "902-555-0177", textOk: false, click: click("gbraid") } as never);
    await processEvents();
    expect((await s.results()).map((r) => r.goal).sort()).toEqual(["booked", "lead"]);
    const course = await saveCourse.orThrow(s.actor, { title: "Ads 101", summary: "", coverId: "", open: true, forClients: false, inOrder: false, passPercent: 80, certificate: false, tag: "", sections: [newSection("Start", [{ ...newLesson("One"), id: "aaaa", body: "Hi" }])] });
    await setCourseLive.orThrow(s.actor, { id: course.id, live: true });
    await joinCourse(course.slug, { name: "Lee Learner", email: `l${rnd()}@x.test`, click: click("fbclid") });
    expect((await s.clicks()).map((c) => [c.kind, c.agent]).sort()).toEqual([["fbclid", "Mozilla/5.0 Test"], ["gbraid", null]]);
  });
});

describe("what came of it", () => {
  it("gives a new client to the last ad on each site, with what they're worth", async () => {
    const s = await setup();
    const p = await s.lead(click("gclid", 5 * DAY));
    const last = click("gclid", DAY);
    await s.lead(last, p.email!);
    await s.lead(click("fbclid", 2 * DAY), p.email!);
    await saveAdGoals.orThrow(s.actor, { goals: FIRST_GOALS, months: 6 });
    const deal = await s.win(p.id);
    // Losing it and winning it again is still one client.
    await moveDeal.orThrow(s.actor, { id: deal, status: "open" });
    await moveDeal.orThrow(s.actor, { id: deal, status: "won" });
    await processEvents();
    const won = (await s.results()).filter((r) => r.goal === "won");
    expect(won.map((r) => [r.site, r.valueCents]).sort()).toEqual([["google", 230_000], ["meta", 230_000]]);
    const [c] = (await s.clicks()).filter((x) => x.id === won.find((r) => r.site === "google")!.adClickId);
    expect(c.clickId).toBe(last.id);
    expect(await adResults(s.actor, 30)).toMatchObject({ google: { lead: { n: 2 }, won: { n: 1, cents: 230_000 } }, meta: { won: { n: 1 } } });
  });

  it("counts an order without its tax, and nothing for a click that's too old or came later", async () => {
    const s = await setup();
    const p = await s.lead(click());
    const [o] = await systemDb().insert(outboundOrders).values({ organizationId: s.organizationId, prospectId: p.id, name: "V", email: p.email!, lines: [], expiresAt: new Date(), itemsCents: 10_000, taxCents: 1_500, totalCents: 11_500, currency: "CAD" } as never).returning();
    expect(await noteAdResult(s.organizationId, p.id, "bought", o.id, new Date())).toBe(true);
    expect((await s.results()).at(-1)).toMatchObject({ goal: "bought", valueCents: 10_000 });
    // Money they were asked for is mostly for a deal, which counts by itself.
    const [ask] = await systemDb().insert(outboundPayRequests).values({ organizationId: s.organizationId, prospectId: p.id, what: "Deposit", currency: "CAD", amountCents: 5000, totalCents: 5000 } as never).returning();
    const [paid] = await systemDb().insert(outboundOrders).values({ organizationId: s.organizationId, prospectId: p.id, name: "V", email: p.email!, lines: [], expiresAt: new Date(), itemsCents: 5000, totalCents: 5000, currency: "CAD", requestId: ask.id } as never).returning();
    expect(await noteAdResult(s.organizationId, p.id, "bought", paid.id, new Date())).toBe(false);
    expect(await noteAdResult(s.organizationId, p.id, "booked", crypto.randomUUID(), new Date(Date.now() - DAY))).toBe(false);
    expect(await noteAdResult(s.organizationId, p.id, "booked", crypto.randomUUID(), new Date(Date.now() + 91 * DAY))).toBe(false);
    // Somebody else's prospect.
    const b = await setup();
    expect(await noteAdResult(b.organizationId, p.id, "booked", crypto.randomUUID(), new Date())).toBe(false);
  });

  it("follows a prospect who gets merged, and forgets old clicks but not what they brought", async () => {
    const s = await setup();
    const p = await s.lead(click());
    const { id: keep } = await addProspect.orThrow(s.actor, { company: "Kept Co" }) as { id: string };
    await mergeProspects.orThrow(s.actor, { keepId: keep, dropId: p.id });
    expect((await s.clicks())[0].prospectId).toBe(keep);
    await s.win(keep);
    expect((await s.results()).map((r) => r.goal)).toEqual(["lead", "won"]);
    await systemDb().update(outboundAdClicks).set({ clickedAt: new Date(Date.now() - 98 * DAY) }).where(eq(outboundAdClicks.organizationId, s.organizationId));
    expect(await clearAdClicks()).toBeGreaterThanOrEqual(1);
    expect(await s.clicks()).toEqual([]);
    expect((await adResults(s.actor, 30)).google.won.n).toBe(1);
    expect(await s.file()).toEqual([]);
  });
});

describe("Google's file", () => {
  const get = (user: string, password: string) => GET(new Request("https://x.test/api/ad-results/google.csv", { headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` } }));

  it("opens only with its own password, and holds only that business", async () => {
    const [a, b] = [await setup(), await setup()];
    const c = click();
    const p = await a.lead(c);
    await a.lead(click("fbclid"));
    await b.lead(click());
    await a.win(p.id);
    const { user, password } = await adsPassword.orThrow(a.actor, {});
    const res = await get(user, password);
    expect(res.status).toBe(200);
    const text = await res.text();
    const lines = text.trim().split(/\r?\n/);
    expect(lines[0].startsWith("Google Click ID")).toBe(true);
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatch(new RegExp(`^"?${c.id}"?,.*New client.*4100\\.00.*CAD`));
    expect(text).not.toContain(p.email!);
    expect((await adResults(a.actor, 30)).lastAt).toBeInstanceOf(Date);

    const other = await adsPassword.orThrow(b.actor, {});
    const mixed = `${password.split(".")[0]}.${other.password.split(".")[1]}`;
    for (const [u, w] of [["", ""], [user, ""], ["Squall2", password], [user, `${password}x`], [user, mixed], [user, "constructor.x"]]) expect((await get(u, w)).status, `${u}:${w}`).toBe(401);
    expect((await GET(new Request("https://x.test/"))).status).toBe(401);
  });

  it("stops the old password when there's a new one, and when the business closes", async () => {
    const s = await setup();
    const old = await adsPassword.orThrow(s.actor, {});
    expect((await adsPassword.orThrow(s.actor, {})).password).toBe(old.password);
    const fresh = await adsPassword.orThrow(s.actor, { fresh: true });
    expect(await adsFile(old.user, old.password)).toBeNull();
    expect(await adsFile(fresh.user, fresh.password)).toHaveLength(1);
    await systemDb().update(organizations).set({ billingStatus: "canceled" }).where(eq(organizations.id, s.organizationId));
    expect(await adsFile(fresh.user, fresh.password)).toBeNull();
  });

  it("uses the names somebody picked and leaves out what's off", async () => {
    const s = await setup();
    const p = await s.lead(click());
    await s.win(p.id);
    const goals = { ...FIRST_GOALS, lead: { on: false, name: "Lead" }, won: { on: true, name: "Signed client" } };
    await saveAdGoals.orThrow(s.actor, { goals, months: 1 });
    expect((await s.file()).map((r) => r[3])).toEqual(["Signed client"]);
    await expect(saveAdGoals.orThrow(s.actor, { goals: { ...goals, booked: { on: true, name: "signed CLIENT" } }, months: 1 })).rejects.toThrow(/own name/);
    for (const name of ["=1+1", "@x", "-x", 'a"b', "a\nb", ""]) await expect(saveAdGoals.orThrow(s.actor, { goals: { ...goals, won: { on: true, name } }, months: 1 }), name).rejects.toThrow();
  });
});

describe("Meta", () => {
  const ready = async () => {
    const s = await setup();
    await connectMeta.orThrow(s.actor, { dataset: "123456789012", token: TOKEN });
    const mine = () => sent.filter((x) => x.dataset === "123456789012" && !x.code);
    return { ...s, mine };
  };
  const only = async (org: string) => systemDb().update(outboundAdSetups).set({ secret: null }).where(and(eq(outboundAdSetups.dataset, "123456789012"), eq(outboundAdSetups.organizationId, org)));

  it("hears about each result once, with nothing about the person", async () => {
    const s = await ready();
    const c = click("fbclid");
    const p = await s.lead(c);
    await s.win(p.id);
    await sendAdResults();
    await sendAdResults();
    expect(s.mine()).toHaveLength(1);
    expect(s.mine()[0].token).toBe(TOKEN);
    expect(s.mine()[0].events).toMatchObject([{ event_name: "Lead" }, { event_name: "Subscribe", custom_data: { value: 4100, currency: "CAD" } }]);
    expect(JSON.stringify(s.mine())).toContain(c.id);
    expect(JSON.stringify(s.mine())).not.toMatch(new RegExp(`${p.email}|Vera`));
    await only(s.organizationId);
  });

  it("tries again an hour later when Meta says no, and shows why", async () => {
    const s = await ready();
    await s.lead(click("fbclid"));
    answer = { ok: false, why: "Meta doesn't accept the access token any more." };
    await sendAdResults();
    expect((await adResults(s.actor, 30)).problem).toMatch(/access token/);
    await sendAdResults();
    expect(s.mine()).toHaveLength(1);
    answer = { ok: true };
    await sendAdResults(new Date(Date.now() + 61 * 60_000));
    expect(s.mine()).toHaveLength(2);
    expect((await adResults(s.actor, 30)).problem).toBeNull();
    // Too old for Meta: never sent, so it can't take the rest down with it.
    await systemDb().update(outboundAdResults).set({ sentAt: null, happenedAt: new Date(Date.now() - 7 * DAY) }).where(eq(outboundAdResults.organizationId, s.organizationId));
    await sendAdResults();
    expect(s.mine()).toHaveLength(2);
    await only(s.organizationId);
  });

  it("keeps results for later when the token can't be read", async () => {
    const s = await ready();
    await s.lead(click("fbclid"));
    await systemDb().update(outboundAdSetups).set({ secret: "garbage" }).where(eq(outboundAdSetups.organizationId, s.organizationId));
    await sendAdResults();
    expect((await adResults(s.actor, 30)).problem).toMatch(/Paste it again/);
    expect((await s.results())[0].sentAt).toBeNull();
    await connectMeta.orThrow(s.actor, { dataset: "123456789012", token: TOKEN });
    await sendAdResults();
    expect(s.mine()).toHaveLength(1);
    await only(s.organizationId);
  });

  it("leaves the lead to the page's own pixel, and stays quiet once disconnected", async () => {
    const s = await ready();
    const p = await s.lead(click("fbclid"), undefined, await s.page("123456789"));
    await sendAdResults();
    expect(s.mine()).toHaveLength(0);
    await disconnectMeta.orThrow(s.actor, {});
    await s.win(p.id);
    await sendAdResults();
    expect(s.mine()).toHaveLength(0);
    expect(await adResults(s.actor, 30)).toMatchObject({ connected: false, dataset: null });
  });

  it("never shows the token again, and needs a new one for another dataset", async () => {
    const s = await ready();
    const [row] = await systemDb().select().from(outboundAdSetups).where(eq(outboundAdSetups.organizationId, s.organizationId));
    expect(row.secret).not.toContain(TOKEN);
    expect(JSON.stringify(await adResults(s.actor, 30))).not.toContain(row.secret!);
    const log = JSON.stringify(await systemDb().select().from(auditLogs).where(eq(auditLogs.organizationId, s.organizationId)));
    expect(log).not.toContain(TOKEN);
    expect(log).not.toContain(row.secret!);
    await connectMeta.orThrow(s.actor, { dataset: "123456789012" });
    await expect(connectMeta.orThrow(s.actor, { dataset: "999456789012" })).rejects.toThrow(/access token/);
    for (const dataset of ["../me", "12", "123456789012/x"]) await expect(connectMeta.orThrow(s.actor, { dataset, token: TOKEN })).rejects.toThrow();
    await expect(testMeta(s.actor, "hello")).rejects.toThrow(/Test events/);
    await testMeta(s.actor, "test123");
    expect(sent.at(-1)).toMatchObject({ code: "TEST123", events: [{ event_name: "Lead" }] });
    await only(s.organizationId);
  });
});

it("is only set up by somebody who may export, and only in the agency", async () => {
  const s = await setup();
  const { actor: rep } = await addMember(s.actor, "sales", "Rita Rep");
  const other = (await createOrgWithOwner(`Wash ${rnd()}`)).actor;
  for (const who of [rep, other]) {
    await expect(adsPassword.orThrow(who, {})).rejects.toThrow();
    await expect(saveAdGoals.orThrow(who, { goals: FIRST_GOALS, months: 1 })).rejects.toThrow();
    await expect(connectMeta.orThrow(who, { dataset: "123456789012", token: TOKEN })).rejects.toThrow();
    await expect(disconnectMeta.orThrow(who, {})).rejects.toThrow();
    await expect(testMeta(who, "TEST1")).rejects.toThrow();
  }
  await expect(adResults(other, 30)).rejects.toThrow();
  // May export, but only works with their own prospects. The file and other apps hold everybody's.
  const mine = { ...s.actor, ownProspectsOnly: true };
  await expect(adsPassword.orThrow(mine, {})).rejects.toThrow(/everybody's/);
  await expect(connectMeta.orThrow(mine, { dataset: "123456789012", token: TOKEN })).rejects.toThrow(/everybody's/);
  await expect(testMeta(mine, "TEST1")).rejects.toThrow(/everybody's/);
  const { id: app } = await saveApp.orThrow(s.actor, { direction: "out", name: "Make", url: "https://hook.eu1.make.com/abcdefghijklmnop1234" });
  await expect(saveApp.orThrow(mine, { id: app, direction: "out", name: "Mine", url: "https://hook.eu1.make.com/zzzzzzzzzzzzzzzz1234" })).rejects.toThrow(/everybody's/);
  await expect(deleteApp.orThrow(mine, { id: app })).rejects.toThrow(/everybody's/);
  await connectMeta.orThrow(s.actor, { dataset: "123456789012", token: TOKEN });
  expect(await adResults(rep, 30)).toMatchObject({ connected: true, dataset: null });
  await disconnectMeta.orThrow(s.actor, {});
  expect(await systemDb().select().from(outboundDeals).where(eq(outboundDeals.organizationId, s.organizationId))).toEqual([]);
});

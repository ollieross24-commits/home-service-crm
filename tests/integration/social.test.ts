import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { files, integrationConnections, leads, leadSources, notifications, organizations, socialPosts, trackingLinks } from "@/server/db/schema";
import { connectHook, copySocialPost, deleteSocialPost, disconnectHook, jobPhotos, markPosted, moveSocialPost, planSeveral, saveSocialPost, saveSocialSettings, socialBoard, socialPost, socialResults, socialSetup, testHook, undoPosted } from "@/server/domain/social";
import { processDuePosts } from "@/server/domain/social/due";
import { pictureUrl, publicPicture } from "@/server/domain/social/pictures";
import { deleteFile, readFileForActor, uploadFile } from "@/server/domain/files";
import { recordScan } from "@/server/domain/marketing/tracking";
import { submitQuoteRequest } from "@/server/domain/quote-form";
import { setAiProviderForTests } from "@/server/integrations/ai";
import { setHookSenderForTests, type HookPost, type HookResult } from "@/server/integrations/social-hook";
import { isoToLocalInput } from "@/lib/tz-input";
import { todayIso, shiftIsoDay } from "@/lib/dates";
import type { Actor } from "@/server/domain/_core/actor";
import { addMember, createOrgWithOwner } from "../support/factories";

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, ...new Array(40).fill(0)]);
const HOUR = 3600_000;
const TZ = "America/Halifax";
const HOOK = "https://hook.us1.make.com/abcdefgh12345";
const inHours = (h: number) => isoToLocalInput(new Date(Date.now() + h * HOUR), TZ);

type Save = Parameters<typeof saveSocialPost.orThrow>[1];
const base = (v: Partial<Save> = {}): Save => ({ body: "Same driveway, same day.", networks: ["facebook", "linkedin"], pictures: [], linkKind: "none", at: "", ...v });
const save = (a: Actor, v: Partial<Save> = {}) => saveSocialPost.orThrow(a, base(v));
const row = async (id: string) => (await systemDb().select().from(socialPosts).where(eq(socialPosts.id, id)))[0];
/** Moves a post's time to the past, as if the hours went by. */
const arrive = (id: string, hoursAgo = 0.1) => systemDb().update(socialPosts).set({ scheduledAt: new Date(Date.now() - hoursAgo * HOUR) }).where(eq(socialPosts.id, id));
const notes = (org: string) => systemDb().select().from(notifications).where(and(eq(notifications.organizationId, org), eq(notifications.type, "social.due")));
const pic = async (a: Actor) => (await uploadFile(a, { name: "p.jpg", bytes: JPG, kind: "photo", entityType: "social", entityId: null })).id;

let sent: { url: string; body: HookPost }[] = [];
let answer: (b: HookPost) => HookResult = () => ({ state: "ok" });
beforeEach(() => {
  sent = [];
  answer = () => ({ state: "ok" });
  setHookSenderForTests(async (url, body) => (sent.push({ url, body: body as HookPost }), answer(body as HookPost)));
});
afterEach(() => {
  setHookSenderForTests(null);
  setAiProviderForTests(null);
});

describe("writing a post", () => {
  it("keeps ideas, plans them in the business's own time, and says what's missing", async () => {
    const { actor } = await createOrgWithOwner();
    const { id } = await save(actor, { versions: { linkedin: "For LinkedIn", x: "Not picked" } });
    expect(await row(id)).toMatchObject({ scheduledAt: null, versions: { linkedin: "For LinkedIn" }, networks: ["facebook", "linkedin"] });
    await save(actor, { id, at: "2030-07-01T10:00" });
    expect((await row(id)).scheduledAt?.toISOString()).toBe("2030-07-01T13:00:00.000Z");
    await expect(save(actor, { body: " " })).rejects.toThrow(/Write something/);
    await expect(save(actor, { networks: [], at: inHours(5) })).rejects.toThrow(/at least one place/);
    await expect(save(actor, { at: inHours(-5) })).rejects.toThrow(/has passed/);
    await expect(save(actor, { linkKind: "own", link: "javascript:alert(1)" })).rejects.toThrow(/full address/);
    await expect(save(actor, { repeatWeeks: 3 })).rejects.toThrow();
  });

  it("only takes pictures uploaded for posts here", async () => {
    const a = await createOrgWithOwner();
    const b = await createOrgWithOwner();
    const mine = await pic(a.actor);
    const theirs = await pic(b.actor);
    const other = (await uploadFile(a.actor, { name: "r.jpg", bytes: JPG, kind: "receipt", entityType: null, entityId: null })).id;
    await save(a.actor, { pictures: [mine] });
    await expect(save(a.actor, { pictures: [theirs] })).rejects.toThrow(/gone/);
    await expect(save(a.actor, { pictures: [other] })).rejects.toThrow(/gone/);
    await expect(uploadFile(a.actor, { name: "x.pdf", bytes: new TextEncoder().encode("%PDF-1.4 something"), kind: "document", entityType: "social", entityId: null })).rejects.toThrow(/JPG, PNG or WebP/);
    expect(await readFileForActor(b.actor, mine)).toBeNull();
  });

  it("clears out pictures no post uses, after a day", async () => {
    const { actor } = await createOrgWithOwner();
    const [used, loose, fresh] = [await pic(actor), await pic(actor), await pic(actor)];
    await save(actor, { pictures: [used] });
    for (const id of [used, loose]) await systemDb().update(files).set({ createdAt: new Date(Date.now() - 30 * HOUR) }).where(eq(files.id, id));
    await pic(actor);
    const live = async (id: string) => !!(await readFileForActor(actor, id));
    expect([await live(used), await live(loose), await live(fresh)]).toEqual([true, false, true]);
  });

  it("copies, moves by day with the hour kept, and deletes", async () => {
    const { actor } = await createOrgWithOwner();
    const { id } = await save(actor, { at: "2030-07-01T16:30" });
    await moveSocialPost.orThrow(actor, { id, day: "2030-12-05" });
    expect(isoToLocalInput((await row(id)).scheduledAt, TZ)).toBe("2030-12-05T16:30");
    await expect(moveSocialPost.orThrow(actor, { id, day: "2020-01-01" })).rejects.toThrow(/passed/);
    const copy = await copySocialPost.orThrow(actor, { id });
    expect(await row(copy.id)).toMatchObject({ body: "Same driveway, same day.", scheduledAt: null, posted: {} });
    await deleteSocialPost.orThrow(actor, { id });
    expect(await row(id)).toBeUndefined();
  });

  it("plans several ready-made posts from a day on", async () => {
    const { actor } = await createOrgWithOwner();
    const from = shiftIsoDay(todayIso(TZ), 1);
    expect(await planSeveral.orThrow(actor, { starters: ["before-after", "meet", "nope"], networks: ["facebook"], from, every: 3, time: "09:15" })).toEqual({ count: 2 });
    const rows = await systemDb().select().from(socialPosts).where(eq(socialPosts.organizationId, actor.organizationId)).orderBy(socialPosts.scheduledAt);
    expect(rows.map((r) => [isoToLocalInput(r.scheduledAt, TZ), r.linkKind])).toEqual([[`${from}T09:15`, "quote"], [`${shiftIsoDay(from, 3)}T09:15`, "none"]]);
  });
});

describe("putting it up", () => {
  it("is done once it's up everywhere, and plans the next one only once", async () => {
    const { actor } = await createOrgWithOwner();
    const { id } = await save(actor, { at: "2030-07-01T10:00", repeatWeeks: 26 });
    expect(await markPosted.orThrow(actor, { id, network: "facebook" })).toEqual({ left: ["linkedin"] });
    expect((await row(id)).doneAt).toBeNull();
    await expect(markPosted.orThrow(actor, { id, network: "x" })).rejects.toThrow(/isn't for X/);
    await expect(markPosted.orThrow(actor, { id, network: "linkedin", url: "javascript:alert(1)" })).rejects.toThrow();
    await markPosted.orThrow(actor, { id, network: "linkedin", url: "https://www.linkedin.com/posts/1" });
    const done = await row(id);
    expect(done.doneAt).not.toBeNull();
    expect(done.posted.linkedin).toMatchObject({ how: "hand", by: actor.userName, url: "https://www.linkedin.com/posts/1" });
    // 26 weeks on is in winter: still 10 o'clock on the clock there.
    expect(isoToLocalInput((await row(done.nextId!)).scheduledAt, TZ)).toBe("2030-12-30T10:00");
    await undoPosted.orThrow(actor, { id, network: "linkedin" });
    expect((await row(id)).doneAt).toBeNull();
    await markPosted.orThrow(actor, { id, network: "linkedin" });
    expect((await systemDb().select().from(socialPosts).where(eq(socialPosts.organizationId, actor.organizationId))).length).toBe(2);
    await expect(save(actor, { id })).rejects.toThrow(/already posted/);
  });

  it("keeps where it's already up, and closes when the rest is taken off", async () => {
    const { actor } = await createOrgWithOwner();
    const { id } = await save(actor, { at: inHours(2) });
    await markPosted.orThrow(actor, { id, network: "facebook" });
    await save(actor, { id, networks: ["facebook"], at: inHours(2) });
    expect((await row(id)).doneAt).not.toBeNull();
  });

  it("reminds whoever wrote it, once, and everyone who can post when they've left", async () => {
    const { actor, organizationId } = await createOrgWithOwner();
    const helper = await addMember(actor, "admin", "Helper");
    const one = await save(helper.actor, { at: inHours(1) });
    await processDuePosts();
    expect(await notes(organizationId)).toHaveLength(0);
    await arrive(one.id);
    await Promise.all([processDuePosts(), processDuePosts()]);
    await processDuePosts();
    const n = await notes(organizationId);
    expect(n.map((x) => [x.userId, x.title, x.link])).toEqual([[helper.user.id, "Time to post: Facebook and LinkedIn", `/social/${one.id}`]]);
    // Planned again for later: it reminds again when that comes.
    await save(actor, { id: one.id, at: inHours(3) });
    await arrive(one.id);
    await processDuePosts();
    expect(await notes(organizationId)).toHaveLength(2);
    const two = await save(helper.actor, { at: inHours(1) });
    await systemDb().update(socialPosts).set({ createdBy: null }).where(eq(socialPosts.id, two.id));
    await arrive(two.id);
    await processDuePosts();
    expect((await notes(organizationId)).filter((x) => x.link === `/social/${two.id}`).map((x) => x.userId)).toContain(actor.userId);
  });
});

describe("posting by itself through Make or Zapier", () => {
  async function connected(networks = ["facebook", "linkedin"]) {
    const o = await createOrgWithOwner("Harbour Wash");
    await connectHook(o.actor, { url: HOOK, networks });
    return o;
  }

  it("hands over each network once, with public pictures, and reminds about the rest", async () => {
    const { actor, organizationId } = await connected(["facebook"]);
    const p = await pic(actor);
    const { id } = await save(actor, { at: inHours(1), auto: true, pictures: [p], linkKind: "own", link: "https://harbour.test/sale" });
    await arrive(id);
    await Promise.all([processDuePosts(), processDuePosts()]);
    await processDuePosts();
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(HOOK);
    expect(sent[0].body).toMatchObject({ test: false, network: "facebook", business: "Harbour Wash", text: "Same driveway, same day.\n\nhttps://harbour.test/sale", link: "https://harbour.test/sale", pictures: [pictureUrl(p)] });
    expect(await row(id)).toMatchObject({ posted: { facebook: { how: "auto", by: "Make" } }, problems: {}, doneAt: null });
    expect((await notes(organizationId))[0].title).toBe("Time to post: LinkedIn");
    const token = sent[0].body.picture!.split("/social-picture/")[1];
    expect((await publicPicture(token))?.type).toBe("image/jpeg");
    expect(await publicPicture(token.replace(/^./, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    const receipt = (await uploadFile(actor, { name: "r.jpg", bytes: JPG, kind: "receipt", entityType: null, entityId: null })).id;
    expect(await publicPicture(pictureUrl(receipt).split("/social-picture/")[1])).toBeNull();
  });

  it("finishes by itself and plans the next one, still automatic", async () => {
    const { actor, organizationId } = await connected();
    const { id } = await save(actor, { at: inHours(1), auto: true, repeatWeeks: 1 });
    await arrive(id);
    await processDuePosts();
    const done = await row(id);
    expect(done.doneAt).not.toBeNull();
    expect(await row(done.nextId!)).toMatchObject({ auto: true, remindedAt: null, posted: {} });
    expect(await notes(organizationId)).toHaveLength(0);
  });

  it("says so when it didn't go out, and warns when it might have", async () => {
    const { actor, organizationId } = await connected();
    answer = (b) => (b.network === "facebook" ? { state: "no", why: "Make is over its limit for now." } : { state: "unsure", why: "Make didn't answer in time." });
    const { id } = await save(actor, { at: inHours(1), auto: true });
    await arrive(id);
    await processDuePosts();
    const r = await row(id);
    expect(r.posted).toEqual({});
    expect(r.problems.facebook).toBe("Make is over its limit for now. Nothing was posted.");
    expect(r.problems.linkedin).toMatch(/Look at your page before you post it by hand/);
    expect((await notes(organizationId))[0].title).toBe("A post needs you: Facebook and LinkedIn");
    await processDuePosts();
    expect(sent).toHaveLength(2);
    await markPosted.orThrow(actor, { id, network: "facebook" });
    expect((await row(id)).problems.facebook).toBeUndefined();
  });

  it("holds back blanks, stale posts, suspended accounts and posts nobody asked to send", async () => {
    const { actor, organizationId } = await connected();
    const blank = await save(actor, { body: "Meet [name]", at: inHours(1), auto: true });
    const stale = await save(actor, { at: inHours(1), auto: true });
    const byHand = await save(actor, { at: inHours(1) });
    await arrive(blank.id);
    await arrive(stale.id, 8);
    await arrive(byHand.id);
    await processDuePosts();
    expect(sent).toHaveLength(0);
    expect((await row(blank.id)).problems.facebook).toMatch(/Fill in \[name\]/);
    expect((await notes(organizationId)).length).toBe(3);
    const frozen = await save(actor, { at: inHours(1), auto: true });
    await arrive(frozen.id);
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, organizationId));
    await processDuePosts();
    expect(sent).toHaveLength(0);
    expect((await row(frozen.id)).remindedAt).toBeNull();
  });

  it("doesn't go out without its picture, and only people who look after posts can delete one", async () => {
    const { actor } = await connected(["facebook"]);
    const p = await pic(actor);
    const { id } = await save(actor, { at: inHours(1), auto: true, networks: ["facebook"], pictures: [p] });
    const office: Actor = { ...actor, permissions: ["jobs.edit", "expenses.edit", "marketing.view"] };
    await expect(deleteFile.orThrow(office, { id: p })).rejects.toThrow(/permission/);
    await deleteFile.orThrow(actor, { id: p });
    await arrive(id);
    await processDuePosts();
    expect(sent).toHaveLength(0);
    expect((await row(id)).problems.facebook).toMatch(/pictures is gone/);
  });

  it("never sends again what someone marked and unmarked", async () => {
    const { actor, organizationId } = await connected();
    const { id } = await save(actor, { at: inHours(1), auto: true });
    await markPosted.orThrow(actor, { id, network: "facebook" });
    await undoPosted.orThrow(actor, { id, network: "facebook" });
    await arrive(id);
    await processDuePosts();
    expect(sent).toHaveLength(0);
    expect(await notes(organizationId)).toHaveLength(1);
  });

  it("only takes real webhook addresses, keeps them secret, and tests with a marked post", async () => {
    const { actor, organizationId } = await createOrgWithOwner();
    await expect(connectHook(actor, { url: "https://169.254.169.254/latest", networks: ["facebook"] })).rejects.toThrow(/webhook address/);
    await expect(connectHook(actor, { url: "", networks: ["facebook"] })).rejects.toThrow(/webhook address/);
    await expect(connectHook(actor, { url: HOOK, networks: [] })).rejects.toThrow(/at least one/);
    await expect(testHook(actor)).rejects.toThrow(/Connect/);
    await connectHook(actor, { url: HOOK, networks: ["x", "facebook", "bogus"] });
    const [saved] = await systemDb().select().from(integrationConnections).where(eq(integrationConnections.organizationId, organizationId));
    expect(JSON.stringify(saved)).not.toContain("abcdefgh12345");
    expect(JSON.stringify(await socialSetup(actor))).not.toContain("abcdefgh12345");
    expect((await socialSetup(actor)).hook).toEqual({ service: "Make", networks: ["facebook", "x"] });
    await testHook(actor);
    expect(sent[0].body).toMatchObject({ test: true, network: "facebook" });
    // Changing the networks keeps the address.
    await connectHook(actor, { url: "", networks: ["linkedin"] });
    await testHook(actor);
    expect(sent[1]).toMatchObject({ url: HOOK, body: { network: "linkedin" } });
    await disconnectHook(actor);
    expect((await socialSetup(actor)).hook).toBeNull();
  });
});

describe("who may do what", () => {
  it("keeps businesses apart, and automatic posts to people who can send", async () => {
    const a = await createOrgWithOwner();
    const b = await createOrgWithOwner();
    const { id } = await save(a.actor, { at: inHours(2), auto: true });
    await expect(socialPost(b.actor, id)).rejects.toThrow(/not found/);
    for (const f of [() => save(b.actor, { id }), () => markPosted.orThrow(b.actor, { id, network: "facebook" }), () => deleteSocialPost.orThrow(b.actor, { id }), () => copySocialPost.orThrow(b.actor, { id }), () => moveSocialPost.orThrow(b.actor, { id, day: "2030-01-01" }), () => undoPosted.orThrow(b.actor, { id, network: "facebook" })])
      await expect(f()).rejects.toThrow(/not found/);
    expect((await socialBoard(b.actor, new Date(0), new Date("2100-01-01"))).any).toBe(false);

    const writer: Actor = { ...a.actor, permissions: ["marketing.view", "marketing.manage"] };
    for (const f of [() => save(writer, { id, at: inHours(3) }), () => save(writer, { at: inHours(3), auto: true }), () => moveSocialPost.orThrow(writer, { id, day: "2030-01-01" }), () => deleteSocialPost.orThrow(writer, { id })]) await expect(f()).rejects.toThrow(/send campaigns/);
    await expect(connectHook(writer, { url: HOOK, networks: ["facebook"] })).rejects.toThrow(/permission/);
    await save(writer);
    const reader: Actor = { ...a.actor, permissions: ["marketing.view"] };
    await expect(save(reader)).rejects.toThrow(/permission/);
    await expect(jobPhotos(reader)).rejects.toThrow(/permission/);
    expect(await jobPhotos(writer)).toEqual([]);
    expect((await socialPost(reader, id)).post.id).toBe(id);
    const tech = await addMember(a.actor, "technician", "Tech");
    await expect(socialPost(tech.actor, id)).rejects.toThrow(/permission/);
    await expect(uploadFile(tech.actor, { name: "p.jpg", bytes: JPG, kind: "photo", entityType: "social", entityId: null })).rejects.toThrow(/permission/);
  });
});

it("links to the quote form count taps, requests and customers for each network", async () => {
  const { actor, organizationId } = await createOrgWithOwner();
  const { id } = await save(actor, { linkKind: "quote" });
  await save(actor, { linkKind: "quote", networks: ["facebook", "google"] });
  const links = await systemDb().select().from(trackingLinks).where(eq(trackingLinks.organizationId, organizationId));
  expect(links.map((l) => l.target).sort()).toEqual(["social:facebook", "social:google", "social:linkedin"]);
  const d = await socialPost(actor, id);
  const fb = links.find((l) => l.target === "social:facebook")!;
  expect(d.each[0]).toMatchObject({ network: "facebook", link: expect.stringContaining(`/r/${fb.code}`) });
  expect(d.each[0].caption).toContain(`/r/${fb.code}`);
  const to = await recordScan(fb.code);
  expect(to).toMatch(new RegExp(`\\?t=${fb.code}$`));
  const slug = to!.split("/q/")[1].split("?")[0];
  expect((await submitQuoteRequest(slug, { name: "Dana Roy", phone: "902-555-0111", src: "website", t: fb.code }, { ip: null })).ok).toBe(true);
  expect(await socialResults(actor)).toEqual(expect.arrayContaining([{ network: "facebook", taps: 1, leads: 1, won: 0 }]));
  const [l] = await systemDb().select({ key: leadSources.key, utm: leads.utmSource }).from(leads).innerJoin(leadSources, eq(leadSources.id, leads.sourceId)).where(eq(leads.organizationId, organizationId));
  expect(l).toEqual({ key: "facebook", utm: "facebook" });
});

it("saves where the business posts", async () => {
  const { actor } = await createOrgWithOwner();
  await saveSocialSettings.orThrow(actor, { networks: ["x", "facebook"], pages: { facebook: "https://www.facebook.com/us", x: "" } });
  expect(await socialSetup(actor)).toMatchObject({ networks: ["facebook", "x"], pages: { facebook: "https://www.facebook.com/us" }, hook: null });
  await expect(saveSocialSettings.orThrow(actor, { networks: [], pages: { facebook: "javascript:alert(1)" } })).rejects.toThrow();
});

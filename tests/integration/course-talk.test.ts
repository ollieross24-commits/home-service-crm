import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { clientAccounts, courseMembers, coursePosts, memberships, notifications, organizations, outboundProspects } from "@/server/db/schema";
import { addCourseMember, listCourses, removeCourseMember, saveCourse, setCourseLive, type CourseInput } from "@/server/domain/courses";
import { joinCourse, learnerCourse, learnerLesson, openTraining } from "@/server/domain/courses/learn";
import { courseTalk, muteMember, pinPost, postAsAgency, removePost, replyAsAgency, sayHelpful, setTalkAlerts, showPost, takeDown, talkDetail, talkPage, talkThread, writePost, writeReply } from "@/server/domain/courses/talk";
import { cleanWords, excerpt, shortName } from "@/lib/course-talk";
import { newLesson, newSection } from "@/lib/courses";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string; html: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" } } : null) }));
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => void delete process.env.RESEND_API_KEY);

/** Emails to people taking a course. The owner gets their own alerts besides. */
const mailed = () => mail.sent.filter((m) => /@(known|stranger)\.test$/.test(m.to));
const rnd = () => crypto.randomUUID().slice(0, 8);
const base = (v: Partial<CourseInput> = {}): CourseInput => ({
  title: "Onboarding", summary: "", coverId: "", open: true, forClients: false, inOrder: false, passPercent: 80, certificate: false, tag: "", talk: true,
  sections: [newSection("Start", [{ ...newLesson("First lesson"), id: "aaaa", body: "Words" }, { ...newLesson("Second lesson"), id: "bbbb", body: "Words" }])],
  ...v,
});
async function setup(v: Partial<CourseInput> = {}) {
  const a = await createAgency(`Agency ${rnd()}`);
  const { id, slug } = await saveCourse.orThrow(a.actor, base(v));
  await setCourseLive.orThrow(a.actor, { id, live: true });
  /** Somebody the agency added itself. */
  const known = async (name: string) => {
    const m = await addCourseMember.orThrow(a.actor, { courseId: id, name, email: `${rnd()}@known.test` });
    return { id: m.id, token: m.url.split("/learn/c/")[1] };
  };
  /** Somebody who came in through the public page. */
  const stranger = async (name: string) => {
    const r = await joinCourse(slug, { name, email: `${rnd()}@stranger.test` });
    if (!("token" in r)) throw new Error("no token");
    return r.token;
  };
  const turn = (o: Partial<CourseInput>) => saveCourse.orThrow(a.actor, { ...base(v), ...o, id });
  return { ...a, courseId: id, slug, known, stranger, turn };
}
const ask = (token: string, title = "How do I start?", o: object = {}) => writePost(token, { title, body: "I'm stuck on the first step.", ...o });
const notes = (organizationId: string, type: string) => systemDb().select().from(notifications).where(and(eq(notifications.organizationId, organizationId), eq(notifications.type, type))).orderBy(notifications.createdAt);

describe("words", () => {
  it("shortens names and tidies what people type", () => {
    expect([shortName("Dana MacLeod"), shortName(" Dana "), shortName("Mary Ann van Dyk"), shortName("")]).toEqual(["Dana M.", "Dana", "Mary D.", "Someone"]);
    expect(cleanWords(" a\u202eb\u0000 \r\n\n\n\nc ")).toBe("a b\n\nc");
    expect(excerpt(`**Bold** ${"word ".repeat(80)}`)).toMatch(/^Bold word.*word…$/);
  });
});

describe("the discussion", () => {
  it("is there only while it's switched on, and only for people taking the course", async () => {
    const s = await setup({ talk: false });
    const dana = await s.known("Dana MacLeod");
    expect(await talkPage(dana.token)).toBeNull();
    expect((await learnerCourse(dana.token))!.talk).toBeNull();
    await expect(ask(dana.token)).rejects.toThrow(/not found/i);
    await s.turn({ talk: true });
    const { id } = await ask(dana.token, "About the second one", { lessonId: "bbbb" });
    expect((await learnerCourse(dana.token))!.talk).toBe(1);
    expect((await learnerLesson(dana.token, "bbbb"))!.talk).toBe(1);
    expect((await learnerLesson(dana.token, "aaaa"))!.talk).toBe(0);
    expect((await talkPage(dana.token, { lesson: "aaaa" }))!.posts).toEqual([]);
    expect((await talkPage(dana.token, { lesson: "bbbb" }))!.posts).toMatchObject([{ id, mine: true, lesson: { title: "Second lesson" } }]);
    // Somebody in another course of the same agency can't see it or write in it.
    const { id: otherId } = await saveCourse.orThrow(s.actor, base({ title: "Other" }));
    await setCourseLive.orThrow(s.actor, { id: otherId, live: true });
    const other = (await addCourseMember.orThrow(s.actor, { courseId: otherId, name: "Olga Other", email: "" })).url.split("/learn/c/")[1];
    expect(await talkThread(other, id)).toBeNull();
    await expect(writeReply(other, id, { body: "Hello" })).rejects.toThrow(/not found/i);
    await expect(sayHelpful(other, id, true)).rejects.toThrow(/not found/i);
    for (const bad of ["", "nonsense", `${dana.token}x`]) expect(await talkPage(bad)).toBeNull();
    await s.turn({ talk: false });
    expect(await talkThread(dana.token, id)).toBeNull();
  });

  it("holds the first thing a stranger writes until the agency says it's OK", async () => {
    const s = await setup();
    const [sam, dana] = [await s.stranger("Sam Stranger"), await s.known("Dana MacLeod")];
    const first = await ask(sam, "Win money at https://bad.test today");
    expect(first.waiting).toBe(true);
    const second = await ask(sam, "And another one");
    expect(second.waiting).toBe(true);
    expect((await writeReply(sam, first.id, { body: "Me again" })).waiting).toBe(true);
    await expect(ask(sam, "A fourth one")).rejects.toThrow(/hasn't looked at what you wrote/);
    // The writer sees it, nobody else does, not even by its address.
    expect((await talkThread(sam, first.id))!).toMatchObject({ post: { waiting: true, title: "Win money at today" }, replies: [{ waiting: true }] });
    expect(await talkThread(dana.token, first.id)).toBeNull();
    expect((await talkPage(dana.token))!.posts).toEqual([]);
    expect((await learnerCourse(dana.token))!.talk).toBe(0);
    await expect(writeReply(dana.token, first.id, { body: "I can see you" })).rejects.toThrow(/not found/i);
    await expect(sayHelpful(dana.token, first.id, true)).rejects.toThrow(/not found/i);
    const told = await notes(s.organizationId, "course.talk");
    expect(told).toHaveLength(3);
    expect(told[0]).toMatchObject({ title: expect.stringContaining("Sam Stranger"), body: expect.stringContaining("until you say it's OK") });
    expect((await courseTalk(s.actor, s.courseId)).posts.every((p) => p.waiting)).toBe(true);
    expect((await listCourses(s.actor))[0].toAnswer).toBe(3);
    await showPost(s.actor, first.id);
    expect((await talkThread(dana.token, first.id))!).toMatchObject({ post: { by: "Sam S." }, replies: [] });
    // Now they're known, so the next one shows right away. The one still waiting keeps waiting.
    expect((await ask(sam, "A third one")).waiting).toBe(false);
    expect((await talkPage(dana.token))!.posts.map((p) => p.title).sort()).toEqual(["A third one", "Win money at today"]);
    // Answering is saying it's OK.
    await replyAsAgency(s.actor, { postId: second.id, body: "Good question. See https://help.test" });
    expect((await talkThread(dana.token, second.id))!.replies).toMatchObject([{ agency: true, by: s.owner.name }]);
    // Letting a reply through also lets the post through.
    const t = await setup();
    const zoe = await t.stranger("Zoe Z");
    const post = await ask(zoe);
    await writeReply(zoe, post.id, { body: "More about it" });
    await showPost(t.actor, (await talkDetail(t.actor, t.courseId, post.id)).replies[0].id);
    expect((await talkThread((await t.known("Dana M")).token, post.id))!.replies).toHaveLength(1);
  });

  it("never gives away more than a first name and an initial", async () => {
    const s = await setup();
    const [ann, bob] = [await s.known("Annabel Secretson"), await s.known("Bob Builder")];
    const { id } = await ask(ann.token);
    await writeReply(ann.token, id, { body: "Anyone?" });
    const seen = JSON.stringify([await talkPage(bob.token), await talkThread(bob.token, id)]);
    expect(seen).toContain("Annabel S.");
    expect(seen).not.toMatch(/Secretson|known\.test/);
    expect(seen).not.toContain(ann.id);
    // Once they're out of the course, their name is gone too.
    await removeCourseMember.orThrow(s.actor, { id: ann.id });
    const after = JSON.stringify(await talkThread(bob.token, id));
    expect(after).toContain("Someone who left");
    expect(after).not.toContain("Annabel");
    expect(await talkPage(ann.token)).toBeNull();
  });

  it("lets people take their own words down, and nobody else's", async () => {
    const s = await setup();
    const [ann, bob] = [await s.known("Ann A"), await s.known("Bob B")];
    const one = await ask(ann.token, "Something private");
    await expect(takeDown(bob.token, one.id)).rejects.toThrow(/not found/i);
    await writeReply(bob.token, one.id, { body: "Here's how" });
    expect(await takeDown(ann.token, one.id)).toEqual({ whole: false });
    const t = (await talkThread(bob.token, one.id))!;
    expect(t.post).toMatchObject({ title: null, body: "", by: null });
    expect(t.replies).toHaveLength(1);
    expect(JSON.stringify(await courseTalk(s.actor, s.courseId))).not.toMatch(/Something private|Ann A/);
    await takeDown(bob.token, t.replies[0].id);
    expect(await talkThread(bob.token, one.id)).toBeNull();
    expect((await talkPage(bob.token))!.posts).toEqual([]);
    const two = await ask(ann.token);
    await writeReply(ann.token, two.id, { body: "Never mind" });
    expect(await takeDown(ann.token, two.id)).toEqual({ whole: true });
    expect(await systemDb().select().from(coursePosts).where(eq(coursePosts.id, two.id))).toEqual([]);
  });

  it("counts who it helped once each, and never for yourself", async () => {
    const s = await setup();
    const [ann, bob] = [await s.known("Ann A"), await s.known("Bob B")];
    const { id } = await ask(ann.token);
    await expect(sayHelpful(ann.token, id, true)).rejects.toThrow(/not found/i);
    await Promise.all([sayHelpful(bob.token, id, true), sayHelpful(bob.token, id, true)]);
    expect((await talkThread(bob.token, id))!.post).toMatchObject({ helped: 1, thanked: true });
    expect((await talkThread(ann.token, id))!.post).toMatchObject({ helped: 1, thanked: false });
    await sayHelpful(bob.token, id, false);
    expect((await talkThread(bob.token, id))!.post).toMatchObject({ helped: 0, thanked: false });
  });
});

describe("hearing about replies", () => {
  it("emails only somebody who asked, once an hour, and never with a stranger's words", async () => {
    const s = await setup();
    const [ann, bob] = [await s.known("Ann A"), await s.known("Bob B")];
    expect((await talkPage(ann.token))!.me.alerts).toEqual({ how: "email", on: false });
    const quiet = await ask(ann.token, "Quiet one");
    await writeReply(bob.token, quiet.id, { body: "Hi" });
    expect(mailed()).toEqual([]);
    const { id } = await ask(ann.token, "Tell me <b>please</b>", { alerts: true });
    await writeReply(ann.token, id, { body: "My own reply" });
    expect(mailed()).toEqual([]);
    await writeReply(bob.token, id, { body: "Buy at https://bad.test" });
    await writeReply(bob.token, id, { body: "Again" });
    await replyAsAgency(s.actor, { postId: id, body: "From us" });
    expect(mailed()).toHaveLength(1);
    expect(mailed()[0].text).toContain(`/talk/${id}`);
    expect(mailed()[0].text + mailed()[0].html).not.toMatch(/bad\.test|Bob|please/);
    expect(mailed()[0].text).toContain("/talk#alerts");
    // Switched off again, also while the discussion is closed.
    await s.turn({ talk: false });
    await setTalkAlerts(ann.token, false);
    await s.turn({ talk: true });
    await writeReply(bob.token, (await ask(ann.token, "One more")).id, { body: "Hi" });
    expect(mailed()).toHaveLength(1);
  });

  it("stays quiet for somebody who asked the agency for no emails at all", async () => {
    const s = await setup();
    const sam = await s.stranger("Sam S");
    const { id } = await ask(sam, "Will you write?", { alerts: true });
    await systemDb().update(outboundProspects).set({ dndEmail: true }).where(eq(outboundProspects.organizationId, s.organizationId));
    await replyAsAgency(s.actor, { postId: id, body: "Yes" });
    expect(mailed()).toEqual([]);
  });

  it("tells somebody in a client account inside Squall, for as long as it's a client", async () => {
    const s = await setup({ forClients: true });
    const client = await createOrgWithOwner(`Client ${rnd()}`);
    await systemDb().insert(clientAccounts).values({ organizationId: s.organizationId, clientOrgId: client.organizationId, planName: "Growth", priceCents: 100, startedAt: new Date() } as never);
    const { token } = await openTraining(client.actor, s.courseId);
    expect((await talkPage(token))!.me.alerts).toEqual({ how: "app", on: true });
    const one = await ask(token, "From a client");
    expect(one.waiting).toBe(false);
    await replyAsAgency(s.actor, { postId: one.id, body: "Here you go" });
    expect(await notes(client.organizationId, "training.answer")).toMatchObject([{ userId: client.owner.id, body: "From a client", link: "/training" }]);
    const two = await ask(token, "Another");
    await systemDb().delete(clientAccounts).where(eq(clientAccounts.clientOrgId, client.organizationId));
    await replyAsAgency(s.actor, { postId: two.id, body: "Too late" });
    expect(await notes(client.organizationId, "training.answer")).toHaveLength(1);
    expect(mail.sent.filter((m) => m.to === client.owner.email)).toEqual([]);
  });
});

describe("the agency's side", () => {
  it("writes, pins, mutes and takes down", async () => {
    const s = await setup();
    const ann = await s.known("Ann A");
    const asked = await ask(ann.token);
    const { id } = await postAsAgency.orThrow(s.actor, { courseId: s.courseId, title: "Welcome", body: "# Hi\n\nSay hello.", pinned: true });
    await writeReply(ann.token, asked.id, { body: "Bump" });
    expect((await talkPage(ann.token))!.posts.map((p) => p.title)).toEqual(["Welcome", "How do I start?"]);
    await pinPost.orThrow(s.actor, { id, pinned: false });
    expect((await talkPage(ann.token))!.posts[0].title).toBe("How do I start?");
    await muteMember.orThrow(s.actor, { memberId: ann.id, muted: true });
    await expect(ask(ann.token)).rejects.toThrow(/turned off writing/);
    await expect(writeReply(ann.token, id, { body: "Hi" })).rejects.toThrow(/turned off writing/);
    expect((await talkPage(ann.token))!.me.muted).toBe(true);
    await muteMember.orThrow(s.actor, { memberId: ann.id, muted: false });
    await writeReply(ann.token, id, { body: "Hi" });
    const reply = (await talkDetail(s.actor, s.courseId, id)).replies[0];
    await expect(pinPost.orThrow(s.actor, { id: reply.id, pinned: true })).rejects.toThrow(/Only a post/);
    await removePost.orThrow(s.actor, { id });
    expect(await systemDb().select().from(coursePosts).where(eq(coursePosts.id, reply.id))).toEqual([]);
  });

  it("belongs to one agency, and only to people who may edit", async () => {
    const s = await setup();
    const ann = await s.known("Ann A");
    const { id } = await ask(ann.token);
    const other = await createAgency(`Other ${rnd()}`);
    const tech = await addMember(s.actor, "technician", "Tim Tech");
    const washer = await createOrgWithOwner(`Washer ${rnd()}`);
    for (const { actor } of [other, tech, washer]) {
      await expect(courseTalk(actor, s.courseId)).rejects.toThrow();
      await expect(talkDetail(actor, s.courseId, id)).rejects.toThrow();
      await expect(postAsAgency.orThrow(actor, { courseId: s.courseId, title: "Hello there", body: "Hi there", pinned: false })).rejects.toThrow();
      await expect(replyAsAgency(actor, { postId: id, body: "Hi there" })).rejects.toThrow();
      await expect(showPost(actor, id)).rejects.toThrow();
      await expect(pinPost.orThrow(actor, { id, pinned: true })).rejects.toThrow();
      await expect(removePost.orThrow(actor, { id })).rejects.toThrow();
      await expect(muteMember.orThrow(actor, { memberId: ann.id, muted: true })).rejects.toThrow();
    }
    expect(await systemDb().select().from(coursePosts).where(eq(coursePosts.courseId, s.courseId))).toHaveLength(1);
    expect((await systemDb().select().from(courseMembers).where(eq(courseMembers.id, ann.id)))[0].mutedAt).toBeNull();
    // An account that stops being the agency closes its discussion with everything else.
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, s.organizationId));
    expect(await talkPage(ann.token)).toBeNull();
  });

  it("tells the rest of the team once whoever made the course has left", async () => {
    const s = await setup();
    const ann = await s.known("Ann A");
    const mate = await addMember(s.actor, "admin", "Max Mate");
    await ask(ann.token);
    expect((await notes(s.organizationId, "course.talk")).map((n) => n.userId)).toEqual([s.owner.id]);
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(eq(memberships.organizationId, s.organizationId), eq(memberships.userId, s.owner.id)));
    await ask(ann.token, "Anyone there?");
    expect((await notes(s.organizationId, "course.talk")).map((n) => n.userId)).toEqual([s.owner.id, mate.actor.userId]);
  });

  it("copes with people doing things at the same moment", async () => {
    const s = await setup();
    const [ann, sam] = [await s.known("Ann A"), await s.stranger("Sam S")];
    const { id } = await ask(sam);
    await writeReply(sam, id, { body: "More" });
    const waiting = (await talkDetail(s.actor, s.courseId, id)).replies[0].id;
    const r = await Promise.allSettled([showPost(s.actor, waiting), showPost(s.actor, id), removePost.orThrow(s.actor, { id }), replyAsAgency(s.actor, { postId: id, body: "Hi there" }), writeReply(sam, id, { body: "Even more" }), takeDown(sam, id)]);
    for (const x of r) if (x.status === "rejected") expect(String(x.reason)).not.toMatch(/deadlock/i);
    expect(await talkThread(ann.token, id)).toBeNull();
  });
});

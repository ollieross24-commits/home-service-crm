import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { courseMembers, courses, memberships, notifications, organizations, outboundImages, outboundMessages, outboundProspects, outboundWorkflowRuns } from "@/server/db/schema";
import { addCourseMember, copyCourse, courseDetail, deleteCourse, emailCourseLink, listCourses, newCourseLink, removeCourseMember, saveCourse, setCourseLive, type CourseInput } from "@/server/domain/courses";
import { answerQuiz, finishLesson, hasTraining, joinCourse, learnerCertificate, learnerCourse, learnerLesson, markSeen, openTraining, previewLesson, publicCourse, training } from "@/server/domain/courses/learn";
import { createClient } from "@/server/domain/clients";
import { addPageImage, addProspect, mergeProspects, messageProspect, prospectDetail, saveWorkflow, setConsent, switchWorkflow } from "@/server/domain/outbound";
import { processEvents } from "@/server/events/processor";
import { newLesson, newSection, type Lesson } from "@/lib/courses";
import { newStep } from "@/lib/outbound-workflows";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
vi.mock("@/server/integrations/credentials", async (orig) => ({ ...(await orig<object>()), getConnection: async (_: string, p: string) => (p === "email_domain" ? { meta: { status: "verified", domain: "agency.test", local: "hi" } } : null) }));
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  mail.sent.length = 0;
});
afterEach(() => void delete process.env.RESEND_API_KEY);

const rnd = () => crypto.randomUUID().slice(0, 8);
const DAY = 86400_000;
const lesson = (id: string, v: Partial<Lesson> = {}): Lesson => ({ ...newLesson(`Lesson ${id}`), id, body: `Secret words of ${id}`, ...v });
const quiz = [
  { id: "q111", q: "One?", options: ["no", "yes"], correct: 1, why: "WHYONE" },
  { id: "q222", q: "Two?", options: ["yes", "no"], correct: 0, why: "" },
];
const base = (v: Partial<CourseInput> = {}): CourseInput => ({
  title: "Onboarding", summary: "", coverId: "", open: true, forClients: false, inOrder: false, passPercent: 80, certificate: true, tag: "",
  sections: [newSection("Start", [lesson("aaaa", { preview: true }), lesson("bbbb", { quiz })]), newSection("Later", [lesson("cccc", { afterDays: 7 })])],
  ...v,
});

async function setup(v: Partial<CourseInput> = {}) {
  const a = await createAgency(`Agency ${rnd()}`);
  await systemDb().update(organizations).set({ addressLine1: "1 Main St", city: "Charlottetown" }).where(eq(organizations.id, a.organizationId));
  const { id, slug } = await saveCourse.orThrow(a.actor, base(v));
  await setCourseLive.orThrow(a.actor, { id, live: true });
  return { ...a, courseId: id, slug };
}
const tokenOf = (r: Awaited<ReturnType<typeof joinCourse>>) => {
  if (!("token" in r)) throw new Error("no token");
  return r.token;
};
const learner = (email = `l${rnd()}@x.test`, name = "Dana Smith") => ({ name, email });
const url = (u: string) => u.split("/learn/c/")[1];

describe("writing a course", () => {
  it("stays closed until it's on, and can't be left half finished while people see it", async () => {
    const a = await createAgency(`Agency ${rnd()}`);
    const { id, slug } = await saveCourse.orThrow(a.actor, base());
    expect(await publicCourse(slug)).toBeNull();
    await setCourseLive.orThrow(a.actor, { id, live: true });
    expect(await publicCourse(slug)).toMatchObject({ title: "Onboarding" });
    await expect(saveCourse.orThrow(a.actor, { ...base({ sections: [newSection("Start", [lesson("aaaa", { body: "" })])] }), id })).rejects.toThrow(/stay complete/);
    const empty = await saveCourse.orThrow(a.actor, base({ sections: [] }));
    await expect(setCourseLive.orThrow(a.actor, { id: empty.id, live: true })).rejects.toThrow(/Add a lesson/);
    const copy = await copyCourse.orThrow(a.actor, { id });
    const all = await listCourses(a.actor);
    expect(all.find((c) => c.id === copy.id)).toMatchObject({ live: false, title: "Onboarding (copy)" });
    expect(new Set(all.map((c) => c.key)).size).toBe(all.length);
  });

  it("belongs to one agency", async () => {
    const s = await setup();
    const other = await createAgency(`Agency ${rnd()}`);
    const plain = await createOrgWithOwner("Island Wash");
    for (const actor of [other.actor, plain.actor]) {
      await expect(courseDetail(actor, s.courseId)).rejects.toThrow();
      await expect(saveCourse.orThrow(actor, { ...base(), id: s.courseId })).rejects.toThrow();
      await expect(deleteCourse.orThrow(actor, { id: s.courseId })).rejects.toThrow();
      await expect(addCourseMember.orThrow(actor, { courseId: s.courseId, name: "Eve", email: "" })).rejects.toThrow();
    }
    const m = await addCourseMember.orThrow(s.actor, { courseId: s.courseId, name: "Sam", email: "sam@x.test" });
    for (const run of [removeCourseMember, newCourseLink]) await expect(run.orThrow(other.actor, { id: m.id })).rejects.toThrow();
    await expect(emailCourseLink(other.actor, m.id)).rejects.toThrow();
    const [pic] = await systemDb().insert(outboundImages).values({ organizationId: other.organizationId, type: "image/png", data: "AA==" }).returning();
    await expect(saveCourse.orThrow(s.actor, { ...base({ coverId: pic.id }), id: s.courseId })).rejects.toThrow(/Picture/);
    await expect(saveCourse.orThrow(s.actor, { ...base({ sections: [newSection("A", [lesson("aaaa", { image: pic.id })])] }), id: s.courseId })).rejects.toThrow(/Picture/);
  });

  it("keeps pictures a course uses when old ones are cleared out", async () => {
    const s = await setup();
    const old = { organizationId: s.organizationId, type: "image/png", data: "AA==", createdAt: new Date(Date.now() - 3 * DAY) };
    const [cover, inside, spare] = await systemDb().insert(outboundImages).values([old, old, old]).returning();
    await saveCourse.orThrow(s.actor, { ...base({ coverId: cover.id, sections: [newSection("A", [lesson("aaaa", { image: inside.id })])] }), id: s.courseId });
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    await addPageImage.orThrow(s.actor, { dataUrl: `data:image/png;base64,${png}` });
    const left = (await systemDb().select({ id: outboundImages.id }).from(outboundImages).where(eq(outboundImages.organizationId, s.organizationId))).map((x) => x.id);
    expect(left).toContain(cover.id);
    expect(left).toContain(inside.id);
    expect(left).not.toContain(spare.id);
  });
});

describe("what leaves the server", () => {
  it("shows strangers the outline and the preview, never the lessons or the answers", async () => {
    const s = await setup();
    expect(JSON.stringify(await publicCourse(s.slug))).not.toMatch(/Secret words|WHYONE|correct/);
    expect((await previewLesson(s.slug, "aaaa"))?.lesson.body).toBe("Secret words of aaaa");
    expect(await previewLesson(s.slug, "bbbb")).toBeNull();
  });

  it("holds back closed lessons, and quiz answers until they pass", async () => {
    const s = await setup();
    const t = tokenOf(await joinCourse(s.slug, learner()));
    const closed = await learnerLesson(t, "cccc");
    expect(closed?.lock).toMatchObject({ kind: "date" });
    expect(JSON.stringify(closed)).not.toMatch(/Secret words/);
    expect(JSON.stringify(await learnerLesson(t, "bbbb"))).not.toMatch(/WHYONE|"correct"/);
    await expect(finishLesson(t, "cccc")).rejects.toThrow(/isn't open/);
    await expect(finishLesson(t, "bbbb")).rejects.toThrow(/Pass the quiz/);
    await expect(answerQuiz(t, "bbbb", { q111: 1 })).rejects.toThrow(/every question/);
    const miss = await answerQuiz(t, "bbbb", { q111: 1, q222: 1 });
    expect(miss).toMatchObject({ passed: false, percent: 50, wrong: ["q222"], answers: null });
    expect(await answerQuiz(t, "bbbb", { q111: 1, q222: 0 })).toMatchObject({ passed: true, percent: 100 });
    expect(JSON.stringify(await learnerLesson(t, "bbbb"))).toMatch(/WHYONE/);
    const [p] = (await courseDetail(s.actor, s.courseId)).people;
    expect(p.lessons).toEqual([expect.objectContaining({ id: "bbbb", score: 100, tries: 2 })]);
  });

  it("closes with the course, the agency and the person", async () => {
    const s = await setup();
    const m = await addCourseMember.orThrow(s.actor, { courseId: s.courseId, name: "Sam", email: "sam@x.test" });
    const t = url(m.url);
    expect(await learnerCourse(t)).toMatchObject({ name: "Sam", total: 3 });
    expect(await learnerCourse(`${t.slice(0, -2)}xx`)).toBeNull();
    const fresh = url((await newCourseLink.orThrow(s.actor, { id: m.id })).url);
    expect(await learnerCourse(t)).toBeNull();
    expect(await learnerCourse(fresh)).not.toBeNull();
    await setCourseLive.orThrow(s.actor, { id: s.courseId, live: false });
    expect(await learnerCourse(fresh)).toBeNull();
    await setCourseLive.orThrow(s.actor, { id: s.courseId, live: true });
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, s.organizationId));
    expect(await learnerCourse(fresh)).toBeNull();
    expect(await publicCourse(s.slug)).toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: null }).where(eq(organizations.id, s.organizationId));
    await removeCourseMember.orThrow(s.actor, { id: m.id });
    expect(await learnerCourse(fresh)).toBeNull();
  });
});

describe("joining", () => {
  it("makes a prospect, and never shows an existing place to whoever types the address", async () => {
    const s = await setup({ tag: "course" });
    const who = learner();
    const t = tokenOf(await joinCourse(s.slug, who));
    const [p] = await systemDb().select().from(outboundProspects).where(and(eq(outboundProspects.organizationId, s.organizationId), eq(outboundProspects.email, who.email)));
    expect(p).toMatchObject({ contactName: "Dana Smith", tags: ["course"], consentBasis: "inquiry", source: "Course: Onboarding" });
    const again = await joinCourse(s.slug, { name: "Somebody Else", email: who.email.toUpperCase() });
    expect(again).toEqual({ already: true, emailed: true, agency: s.actor.organizationName });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ to: who.email });
    expect(mail.sent[0].text).toContain(t);
    expect((await learnerCourse(t))?.name).toBe("Dana Smith");
  });

  it("typing the email on someone's record doesn't lead into the place they were given", async () => {
    const s = await setup();
    const { id } = await addProspect.orThrow(s.actor, { company: "Island HVAC", phone: "9025550123", contactName: "Pat Private" } as never);
    await addCourseMember.orThrow(s.actor, { courseId: s.courseId, name: "", email: "", prospectId: id });
    const email = `pat${rnd()}@x.test`;
    await systemDb().update(outboundProspects).set({ email }).where(eq(outboundProspects.id, id));
    const t = tokenOf(await joinCourse(s.slug, { name: "Eve", email }));
    expect((await learnerCourse(t))?.name).toBe("Eve");
  });

  it("keeps people's links from staff who can only look", async () => {
    const s = await setup();
    await joinCourse(s.slug, learner());
    expect((await courseDetail(s.actor, s.courseId)).people[0].url).toMatch(/learn\/c\//);
    expect((await courseDetail({ ...s.actor, permissions: ["leads.view"] }, s.courseId)).people[0].url).toBeNull();
  });

  it("only where anyone may join", async () => {
    const s = await setup({ open: false });
    expect(await publicCourse(s.slug)).toBeNull();
    expect(await previewLesson(s.slug, "aaaa")).toBeNull();
    await expect(joinCourse(s.slug, learner())).rejects.toThrow();
  });

  it("two at once with one address end up in one place", async () => {
    const s = await setup();
    const who = learner();
    await Promise.allSettled([joinCourse(s.slug, who), joinCourse(s.slug, who), joinCourse(s.slug, who)]);
    expect(await systemDb().select().from(courseMembers).where(eq(courseMembers.courseId, s.courseId))).toHaveLength(1);
  });
});

describe("finishing", () => {
  it("counts once, tells the owner and gives the certificate", async () => {
    const s = await setup();
    const t = tokenOf(await joinCourse(s.slug, learner()));
    const later = new Date(Date.now() + 8 * DAY);
    await finishLesson(t, "aaaa", later);
    await answerQuiz(t, "bbbb", { q111: 1, q222: 0 }, later);
    expect(await learnerCertificate(t)).toBeNull();
    const [one, two] = await Promise.all([finishLesson(t, "cccc", later), finishLesson(t, "cccc", later)]);
    expect([one, two].every((x) => x.finished && x.certificate && x.next === null)).toBe(true);
    expect(await learnerCertificate(t)).toMatchObject({ name: "Dana Smith", course: "Onboarding" });
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, s.organizationId), eq(notifications.type, "course.finished")));
    expect(told).toHaveLength(1);
    expect((await listCourses(s.actor))[0]).toMatchObject({ people: 1, finished: 1 });
    // A lesson added later doesn't take the certificate back.
    await saveCourse.orThrow(s.actor, { ...base({ sections: [newSection("Start", [lesson("aaaa"), lesson("dddd")])] }), id: s.courseId });
    expect(await learnerCertificate(t)).not.toBeNull();
    expect(await learnerCourse(t)).toMatchObject({ done: 1, total: 2, next: "dddd" });
  });

  it("starts workflows when they really open it, and when they finish", async () => {
    const s = await setup({ sections: [newSection("A", [lesson("aaaa")])] });
    const make = async (type: "course_started" | "course_finished", value: string) => {
      const { id } = await saveWorkflow.orThrow(s.actor, { name: type, trigger: { type, value, rules: [] }, steps: [{ ...newStep("tag"), add: type } as never], again: false, stopOnReply: false, stopOnBooked: false });
      await switchWorkflow.orThrow(s.actor, { id, on: true });
      return id;
    };
    const started = await make("course_started", s.courseId);
    const finished = await make("course_finished", "");
    const other = await make("course_finished", crypto.randomUUID());
    const count = async (id: string) => (await systemDb().select().from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, id))).length;
    const t = tokenOf(await joinCourse(s.slug, learner()));
    await learnerCourse(t);
    await processEvents();
    expect(await count(started)).toBe(0);
    await Promise.all([markSeen(t), markSeen(t)]);
    await markSeen(t);
    await finishLesson(t, "aaaa");
    for (let i = 0; i < 5; i++) await processEvents();
    expect([await count(started), await count(finished), await count(other)]).toEqual([1, 1, 0]);
  });
});

describe("in messages", () => {
  it("gives each person their own link, and only when it's sent", async () => {
    const s = await setup();
    const { id } = await addProspect.orThrow(s.actor, { company: "Island HVAC", phone: "", email: `p${rnd()}@x.test`, contactName: "Dana Smith" } as never);
    await setConsent.orThrow(s.actor, { id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    await expect(messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Hi", body: "Here: {{course.nope}}" })).rejects.toThrow(/live course called nope/);
    const people = () => systemDb().select().from(courseMembers).where(eq(courseMembers.courseId, s.courseId));
    await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Later", body: "Here: {{course.onboarding}}", sendAt: new Date(Date.now() + DAY).toISOString() });
    expect(await people()).toHaveLength(0);
    const r = await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Now", body: "Here: {{course.onboarding}}" });
    expect(r.status).toBe("sent");
    const [m] = await people();
    expect(m).toMatchObject({ prospectId: id, source: "message", name: "Dana Smith" });
    const [sent] = await systemDb().select().from(outboundMessages).where(eq(outboundMessages.id, r.id));
    const t = /learn\/c\/([\w.-]+)/.exec(sent.body)![1];
    expect((await learnerCourse(t))?.name).toBe("Dana Smith");
    await messageProspect(s.actor, { prospectId: id, channel: "email", subject: "Again", body: "Here: {{course.onboarding}}" });
    expect(await people()).toHaveLength(1);
  });

  it("follows a prospect into the one it's merged with", async () => {
    const s = await setup();
    const add = async (company: string) => (await addProspect.orThrow(s.actor, { company, phone: "", email: `p${rnd()}@x.test`, contactName: "Dana" } as never)).id;
    const [keep, drop] = [await add("Keep"), await add("Drop")];
    await addCourseMember.orThrow(s.actor, { courseId: s.courseId, name: "", email: "", prospectId: drop });
    await mergeProspects.orThrow(s.actor, { keepId: keep, dropId: drop });
    const [m] = await systemDb().select().from(courseMembers).where(eq(courseMembers.courseId, s.courseId));
    expect(m.prospectId).toBe(keep);
    expect(JSON.stringify(await prospectDetail(s.actor, keep)).includes("Added to Onboarding")).toBe(true);
  });
});

describe("inside a client account", () => {
  async function client(s: Awaited<ReturnType<typeof setup>>) {
    const c = await createOrgWithOwner(`Client ${rnd()}`);
    const { clientAccounts } = await import("@/server/db/schema");
    await systemDb().insert(clientAccounts).values({ organizationId: s.organizationId, clientOrgId: c.organizationId, planName: "Growth", priceCents: 20000 } as never);
    return c;
  }

  it("shows only what the agency shares with clients, each person with their own progress", async () => {
    const s = await setup({ forClients: true, open: false });
    await saveCourse.orThrow(s.actor, base({ title: "For leads only" }));
    const c = await client(s);
    const { actor: tech } = await addMember(c.actor, "technician", "Terry Tech");
    expect(await hasTraining(c.organizationId)).toBe(true);
    expect(await hasTraining(s.organizationId)).toBe(false);
    expect(await training((await createOrgWithOwner("Stranger")).actor)).toBeNull();
    const list = await training(c.actor);
    expect(list?.courses.map((x) => x.title)).toEqual(["Onboarding"]);
    expect(JSON.stringify(list)).not.toMatch(/Secret words/);
    const mine = await openTraining(c.actor, s.courseId);
    expect(await openTraining(c.actor, s.courseId)).toEqual(mine);
    const theirs = await openTraining(tech, s.courseId);
    expect(theirs.token).not.toBe(mine.token);
    await finishLesson(mine.token, "aaaa");
    expect((await training(c.actor))?.courses[0]).toMatchObject({ done: 1, total: 3 });
    expect((await training(tech))?.courses[0]).toMatchObject({ done: 0 });
    const people = (await courseDetail(s.actor, s.courseId)).people;
    expect(people).toHaveLength(2);
    // Their link is theirs: the agency sees progress, not a way in.
    expect(people.every((p) => p.url === null && p.business)).toBe(true);
    await expect(newCourseLink.orThrow(s.actor, { id: people[0].id })).rejects.toThrow(/their own account/);
    await expect(emailCourseLink(s.actor, people[0].id)).rejects.toThrow(/their own account/);
    expect((await learnerCourse(mine.token))?.done).toBe(1);
  });

  it("ends when they leave the business, or the course stops being shared", async () => {
    const s = await setup({ forClients: true, open: false });
    const c = await client(s);
    const { actor: tech } = await addMember(c.actor, "technician", "Terry Tech");
    const t = (await openTraining(tech, s.courseId)).token;
    const mine = (await openTraining(c.actor, s.courseId)).token;
    expect(await learnerCourse(t)).not.toBeNull();
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(eq(memberships.organizationId, c.organizationId), eq(memberships.userId, tech.userId!)));
    expect(await learnerCourse(t)).toBeNull();
    expect(await learnerCourse(mine)).not.toBeNull();
    await systemDb().update(courses).set({ forClients: false }).where(eq(courses.id, s.courseId));
    expect(await learnerCourse(mine)).toBeNull();
    expect(await hasTraining(c.organizationId)).toBe(false);
    await expect(openTraining(c.actor, s.courseId)).rejects.toThrow();
  });

  it("isn't open to a business that isn't the agency's client", async () => {
    const s = await setup({ forClients: true });
    const stranger = await createOrgWithOwner("Stranger");
    await expect(openTraining(stranger.actor, s.courseId)).rejects.toThrow();
  });
});

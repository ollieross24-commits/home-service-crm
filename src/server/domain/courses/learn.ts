import "server-only";
import { z } from "zod";
import { and, asc, count, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { clientAccounts, courseMembers, coursePosts, courseProgress, courses, memberships, organizations, outboundProspects } from "@/server/db/schema";
import { doneCount, gradeQuiz, lessonsOf, lockOf, nextLesson, withoutAnswers, type Lesson, type Lock, type Section } from "@/lib/courses";
import { videoEmbed } from "@/lib/landing-pages";
import { longId, readSignedId } from "@/server/security/signed";
import { rateLimit } from "@/server/security/rate-limit";
import { scheduleEventProcessing } from "@/server/events/schedule";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { notifyAboutProspect } from "../notifications";
import { changeTags } from "../outbound/contacts";
import { liveAgency, recordActivity, visitorCtx } from "../outbound/gate";
import { adInput, fromAd, intakeProspect, plainName } from "../outbound/intake";
import { enroll, learnPurpose, learnToken, sendCourseLink, type Course, type Member } from "./index";

/**
 * Taking a course. Nobody here is signed in: a public page shows what's inside, and a private link is what lets someone
 * learn. A lesson's words only leave the server once that person may open it, and quiz answers only once they've passed.
 */
const C = courses;
const M = courseMembers;
const G = courseProgress;
type Org = typeof organizations.$inferSelect;

const face = (o: Org) => ({ id: o.id, name: o.name, timezone: o.timezone, logoUrl: o.logoData ? `/api/logo/${o.id}` : o.logoUrl, accent: o.branding?.primaryColor ?? null });

/** What's on the list for someone who can't read the lesson: no words, no video, no quiz. */
const outline = (sections: Section[]) => sections.filter((s) => s.lessons.length).map((s) => ({ id: s.id, title: s.title, lessons: s.lessons.map((l) => ({ id: l.id, title: l.title, minutes: l.minutes, quiz: l.quiz.length > 0, preview: l.preview })) }));

const content = (l: Lesson) => ({ id: l.id, title: l.title, minutes: l.minutes, embed: l.video ? videoEmbed(l.video) : null, body: l.body, image: l.image, links: l.links });

// ---- The public page ----

async function openCourse(slug: string): Promise<{ c: Course; org: Org } | null> {
  const db = systemDb() as unknown as Tx;
  const [c] = await db.select().from(C).where(and(eq(C.slug, slug), eq(C.live, true), eq(C.open, true)));
  const org = c ? await liveAgency(db, c.organizationId) : null;
  return c && org ? { c, org } : null;
}

export async function publicCourse(slug: string) {
  const f = await openCourse(slug);
  if (!f) return null;
  const { c, org } = f;
  return { id: c.id, title: c.title, summary: c.summary, coverId: c.coverId, sections: outline(c.sections), certificate: c.certificate, org: face(org) };
}

/** A lesson anyone can read before joining. */
export async function previewLesson(slug: string, lessonId: string) {
  const f = await openCourse(slug);
  const l = f ? lessonsOf(f.c.sections).find((x) => x.id === lessonId && x.preview) : null;
  return f && l ? { course: { title: f.c.title }, lesson: { ...content(l), quiz: l.quiz.length > 0 }, org: face(f.org) } : null;
}

const joinInput = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter your email")),
  company: z.string().trim().max(120).default(""),
  timezone: z.string().max(60).optional(),
  click: adInput,
});

/**
 * Someone joins from the public page. A new person goes straight in. If the address already has a place, its link is
 * emailed instead of shown, because whoever typed the address may not be the person it belongs to.
 */
export async function joinCourse(slug: string, raw: z.input<typeof joinInput>, affiliate: string | null = null): Promise<{ token: string } | { already: true; emailed: boolean; agency: string }> {
  const v = joinInput.parse(raw);
  const f = await openCourse(slug);
  if (!f) throw notFound("Course");
  const { c, org } = f;
  const name = plainName(v.name);
  if (name.length < 2) throw invalid("Enter your name", { name: ["Enter your name"] });
  const ad = await fromAd(org.id, v.click, `/learn/${c.slug}`);
  const r = await withSystemTenant({ organizationId: org.id, userId: null }, async (tx) => {
    const ctx = visitorCtx(tx, org.id);
    const { prospect: p, isNew: newProspect } = await intakeProspect(ctx, { name, company: v.company, email: v.email, timezone: v.timezone, source: `Course: ${c.title}`.slice(0, 120), affiliate, ad, consentNote: `Joined the course ${c.title}` });
    const { member, isNew } = await enroll(tx, c, { name, email: v.email, prospectId: p.id, source: "page" });
    if (!isNew) return { member, isNew };
    if (newProspect && c.createdBy) await tx.update(outboundProspects).set({ ownerId: c.createdBy }).where(eq(outboundProspects.id, p.id));
    if (c.tag) await changeTags(ctx, p, [c.tag]).catch(() => null);
    await recordActivity(tx, ctx.actor, p.id, { kind: "course", title: `Joined ${c.title}`, link: `/outbound/courses/${c.id}?tab=people` });
    return { member, isNew };
  });
  scheduleEventProcessing();
  if (r.isNew) return { token: learnToken(r.member) };
  const emailed = (await rateLimit(`course-link:${r.member.id}`, 2, 3600)) ? !(await sendCourseLink(org, c, r.member)) : true;
  return { already: true, emailed, agency: org.name };
}

// ---- Someone's own place ----

export type Place = { m: Member; c: Course; org: Org; done: Set<string>; rows: (typeof G.$inferSelect)[] };

/** Whoever holds a private link, as long as the course is on and it's still theirs to take. */
export async function placeOf(token: string): Promise<Place | null> {
  const id = longId(String(token).split(".")[0] ?? "");
  if (!id) return null;
  const db = systemDb() as unknown as Tx;
  const [m] = await db.select().from(M).where(eq(M.id, id));
  if (!m || readSignedId(learnPurpose(m.keyVersion), token) !== m.id || m.endedAt) return null;
  const [c] = await db.select().from(C).where(and(eq(C.id, m.courseId), eq(C.live, true)));
  const org = c ? await liveAgency(db, c.organizationId) : null;
  if (!c || !org) return null;
  // Someone who opened it from a client account has it while they work there, it's shown there, and it's still a client.
  if (m.userId && !(c.forClients && m.clientOrgId && (await stillThere(db, org.id, m.clientOrgId, m.userId)))) return null;
  const rows = await db.select().from(G).where(eq(G.memberId, m.id));
  return { m, c, org, rows, done: new Set(rows.filter((g) => g.doneAt).map((g) => g.lessonId)) };
}

/** Whether a link stopped working because they stopped paying, so they can be told that instead of nothing. */
export async function endedPlace(token: string): Promise<{ org: ReturnType<typeof face>; title: string; email: string | null } | null> {
  const id = longId(String(token).split(".")[0] ?? "");
  if (!id) return null;
  const db = systemDb() as unknown as Tx;
  const [r] = await db.select({ m: M, c: C }).from(M).innerJoin(C, eq(C.id, M.courseId)).where(eq(M.id, id));
  if (!r?.m.endedAt || readSignedId(learnPurpose(r.m.keyVersion), token) !== r.m.id) return null;
  const org = await liveAgency(db, r.c.organizationId);
  return org ? { org: face(org), title: r.c.title, email: org.email } : null;
}

export async function stillThere(db: Tx, agencyId: string, clientOrgId: string, userId: string) {
  const [r] = await db
    .select({ id: clientAccounts.id })
    .from(clientAccounts)
    .innerJoin(memberships, and(eq(memberships.organizationId, clientAccounts.clientOrgId), eq(memberships.userId, userId), eq(memberships.status, "active")))
    .where(and(eq(clientAccounts.organizationId, agencyId), eq(clientAccounts.clientOrgId, clientOrgId)));
  return !!r;
}

const rules = (p: Place) => ({ joinedAt: p.m.joinedAt, done: p.done, inOrder: p.c.inOrder });
export type LockView = { kind: "date"; opensAt: string } | { kind: "order"; after: string } | null;
const lockView = (l: Lock): LockView => (l?.kind === "date" ? { kind: "date", opensAt: l.opensAt.toISOString() } : l);

/** What every page of someone's own course shows at the top. */
export const courseHead = (p: Place) => ({ course: { id: p.c.id, title: p.c.title, summary: p.c.summary, coverId: p.c.coverId }, org: face(p.org), inApp: !!p.m.userId });

/** How many posts there are to read, about one lesson or the whole course. Empty when the course has no discussion. */
async function talkCount(p: Place, lessonId?: string): Promise<number | null> {
  if (!p.c.talk) return null;
  const [r] = await systemDb().select({ n: count() }).from(coursePosts).where(and(eq(coursePosts.courseId, p.c.id), isNull(coursePosts.parentId), isNotNull(coursePosts.shownAt), isNull(coursePosts.goneAt), lessonId ? eq(coursePosts.lessonId, lessonId) : undefined));
  return r.n;
}

const map = (p: Place, now: Date) => ({
  ...courseHead(p),
  name: p.m.name,
  total: lessonsOf(p.c.sections).length,
  done: doneCount(p.c.sections, p.done),
  next: nextLesson(p.c.sections, rules(p), now)?.id ?? null,
  certificate: p.c.certificate && !!p.m.completedAt,
  sections: outline(p.c.sections).map((s) => ({ ...s, lessons: s.lessons.map((l) => ({ ...l, done: p.done.has(l.id), lock: lockView(lockOf(p.c.sections, l.id, rules(p), now)) })) })),
});
export type CourseMap = ReturnType<typeof map>;

/** Someone's own page: every lesson, what's done and what opens when. */
export async function learnerCourse(token: string, now = new Date()) {
  const p = await placeOf(token);
  return p ? { ...map(p, now), talk: await talkCount(p) } : null;
}

export async function learnerLesson(token: string, lessonId: string, now = new Date()) {
  const p = await placeOf(token);
  const all = p ? lessonsOf(p.c.sections) : [];
  const at = all.findIndex((l) => l.id === lessonId);
  if (!p || at < 0) return null;
  const l = all[at];
  const lock = lockView(lockOf(p.c.sections, l.id, rules(p), now));
  const passed = p.done.has(l.id);
  const g = p.rows.find((x) => x.lessonId === l.id);
  return {
    ...map(p, now),
    talk: await talkCount(p, l.id),
    lock,
    passed,
    lesson: lock ? { id: l.id, title: l.title } : content(l),
    quiz: lock || !l.quiz.length ? null : { questions: withoutAnswers(l.quiz), passPercent: p.c.passPercent, score: g?.score ?? null, answers: passed ? l.quiz.map(({ id, correct, why }) => ({ id, correct, why })) : null },
    before: all[at - 1]?.id ?? null,
    after: all[at + 1] ? { id: all[at + 1].id, title: all[at + 1].title } : null,
  };
}

/**
 * They really opened it: the page runs this once it's on screen, so a link preview in a text doesn't count. The first
 * time starts workflows that wait for it.
 */
export async function markSeen(token: string, now = new Date()) {
  const p = await placeOf(token);
  if (!p) return;
  const first = !p.m.lastSeenAt;
  const stale = or(isNull(M.lastSeenAt), lt(M.lastSeenAt, new Date(now.getTime() - 5 * 60_000)));
  await withSystemTenant({ organizationId: p.org.id, userId: null }, async (tx) => {
    const [m] = await tx.update(M).set({ lastSeenAt: now }).where(and(eq(M.id, p.m.id), first ? isNull(M.lastSeenAt) : stale)).returning();
    if (!m || !first || !m.prospectId) return;
    await recordActivity(tx, { organizationId: p.org.id, userId: null }, m.prospectId, { kind: "course", title: `${m.userId ? `${m.name} started` : "Started"} ${p.c.title}`, link: `/outbound/courses/${p.c.id}?tab=people` });
    await visitorCtx(tx, p.org.id).emit({ type: "outbound.course_started", entityType: "outbound_prospect", entityId: m.prospectId, payload: { courseId: p.c.id, memberId: m.id } });
  });
  if (first) scheduleEventProcessing();
}

type Finish = { next: string | null; finished: boolean; certificate: boolean };

/** Writes a lesson down as done, and the whole course when it was the last one. */
async function finish(p: Place, lessonId: string, quiz: { percent: number; passed: boolean } | null, now: Date): Promise<Finish> {
  const passed = !quiz || quiz.passed;
  const r = await withSystemTenant({ organizationId: p.org.id, userId: null }, async (tx) => {
    // One at a time for each person, so finishing the last two lessons at once still finishes the course once.
    const [m] = await tx.select().from(M).where(eq(M.id, p.m.id)).for("update");
    if (!m) throw notFound("Course");
    const doneAt = passed ? now : null;
    const [before] = await tx.select({ doneAt: G.doneAt }).from(G).where(and(eq(G.memberId, m.id), eq(G.lessonId, lessonId)));
    if (passed && !before?.doneAt && m.prospectId) await visitorCtx(tx, p.org.id).emit({ type: "outbound.lesson_done", entityType: "outbound_prospect", entityId: m.prospectId, payload: { courseId: p.c.id, memberId: m.id, lessonId } });
    await tx
      .insert(G)
      .values({ memberId: m.id, lessonId, organizationId: p.org.id, doneAt, score: quiz?.percent ?? null, tries: quiz ? 1 : 0 })
      .onConflictDoUpdate({
        target: [G.memberId, G.lessonId],
        set: { doneAt: sql`coalesce(${G.doneAt}, excluded.done_at)`, score: sql`greatest(${G.score}, excluded.score)`, tries: sql`${G.tries} + excluded.tries` },
      });
    const done = new Set((await tx.select().from(G).where(eq(G.memberId, m.id))).filter((g) => g.doneAt).map((g) => g.lessonId));
    const now_ = { ...p, done };
    const all = doneCount(p.c.sections, done) === lessonsOf(p.c.sections).length;
    const first = all && !m.completedAt;
    if (first) {
      await tx.update(M).set({ completedAt: now }).where(eq(M.id, m.id));
      if (m.prospectId) {
        await recordActivity(tx, { organizationId: p.org.id, userId: null }, m.prospectId, { kind: "course", title: `${m.userId ? `${m.name} finished` : "Finished"} ${p.c.title}`, link: `/outbound/courses/${p.c.id}?tab=people` });
        await visitorCtx(tx, p.org.id).emit({ type: "outbound.course_finished", entityType: "outbound_prospect", entityId: m.prospectId, payload: { courseId: p.c.id, memberId: m.id } });
      }
    }
    const [owner] = first && m.prospectId ? await tx.select({ id: outboundProspects.ownerId }).from(outboundProspects).where(eq(outboundProspects.id, m.prospectId)) : [];
    return { first, m, owner: owner?.id ?? null, next: nextLesson(p.c.sections, rules(now_), now)?.id ?? null, finished: all };
  });
  scheduleEventProcessing();
  if (r.first) {
    const who = r.owner ?? p.c.createdBy;
    if (who) await notifyAboutProspect(p.org.id, r.m.prospectId, who, "leads.edit", { type: "course.finished", title: `${r.m.name} finished ${p.c.title}`, body: "A good moment to ask how it's going.", link: r.m.prospectId ? `/outbound/prospects/${r.m.prospectId}` : `/outbound/courses/${p.c.id}?tab=people` }).catch((e) => console.error(e));
  }
  return { next: r.next, finished: r.finished, certificate: r.finished && p.c.certificate };
}

async function openLesson(token: string, lessonId: string, now: Date): Promise<{ p: Place; l: Lesson }> {
  const p = await placeOf(token);
  const l = p ? lessonsOf(p.c.sections).find((x) => x.id === lessonId) : null;
  if (!p || !l) throw notFound("Lesson");
  if (lockOf(p.c.sections, l.id, rules(p), now)) throw precondition("This lesson isn't open yet.");
  return { p, l };
}

export async function finishLesson(token: string, lessonId: string, now = new Date()): Promise<Finish> {
  const { p, l } = await openLesson(token, lessonId, now);
  if (l.quiz.length && !p.done.has(l.id)) throw precondition("Pass the quiz to finish this lesson.");
  return finish(p, l.id, null, now);
}

export async function answerQuiz(token: string, lessonId: string, raw: unknown, now = new Date()) {
  const { p, l } = await openLesson(token, lessonId, now);
  if (!l.quiz.length) throw precondition("This lesson has no quiz.");
  const answers = z.record(z.string().max(12), z.number().int().min(0).max(10)).parse(raw);
  if (l.quiz.some((q) => answers[q.id] === undefined)) throw invalid("Answer every question first.");
  const g = gradeQuiz(l.quiz, answers, p.c.passPercent);
  const f = await finish(p, l.id, g, now);
  return { ...f, percent: g.percent, passed: g.passed, wrong: g.wrong, passPercent: p.c.passPercent, answers: g.passed ? l.quiz.map(({ id, correct, why }) => ({ id, correct, why })) : null };
}

export async function learnerCertificate(token: string) {
  const p = await placeOf(token);
  if (!p || !p.c.certificate || !p.m.completedAt) return null;
  return { name: p.m.name, course: p.c.title, completedAt: p.m.completedAt, org: face(p.org) };
}

// ---- Inside a client account ----

/** The agency behind this account, when it still looks after it. */
async function agencyOf(clientOrgId: string) {
  const [a] = await systemDb().select({ agencyId: clientAccounts.organizationId, prospectId: clientAccounts.prospectId }).from(clientAccounts).where(eq(clientAccounts.clientOrgId, clientOrgId));
  const org = a ? await liveAgency(systemDb() as unknown as Tx, a.agencyId) : null;
  return a && org ? { org, prospectId: a.prospectId } : null;
}
const shown = (agencyId: string) => and(eq(C.organizationId, agencyId), eq(C.live, true), eq(C.forClients, true));

/** Whether Training belongs in this account's menu. One small query, because every page asks. */
export async function hasTraining(clientOrgId: string): Promise<boolean> {
  const [r] = await systemDb()
    .select({ id: C.id })
    .from(clientAccounts)
    .innerJoin(C, and(eq(C.organizationId, clientAccounts.organizationId), eq(C.live, true), eq(C.forClients, true)))
    .innerJoin(organizations, and(eq(organizations.id, clientAccounts.organizationId), isNull(organizations.deletedAt), isNull(organizations.suspendedAt), eq(organizations.billingStatus, "exempt")))
    .where(eq(clientAccounts.clientOrgId, clientOrgId))
    .limit(1);
  return !!r;
}

export async function training(actor: Actor) {
  const a = await agencyOf(actor.organizationId);
  if (!a) return null;
  const db = systemDb();
  const rows = await db.select().from(C).where(shown(a.org.id)).orderBy(asc(C.createdAt));
  if (!rows.length) return null;
  const mine = await db.select().from(M).where(and(eq(M.userId, actor.userId!), eq(M.clientOrgId, actor.organizationId)));
  const progress = mine.length ? await db.select().from(G).innerJoin(M, eq(M.id, G.memberId)).where(and(eq(M.userId, actor.userId!), eq(M.clientOrgId, actor.organizationId))) : [];
  return {
    agency: a.org.name,
    courses: rows.map((c) => {
      const m = mine.find((x) => x.courseId === c.id);
      const done = new Set(progress.filter((x) => x.course_progress.memberId === m?.id && x.course_progress.doneAt).map((x) => x.course_progress.lessonId));
      return { id: c.id, title: c.title, summary: c.summary, coverId: c.coverId, sections: outline(c.sections), total: lessonsOf(c.sections).length, done: doneCount(c.sections, done), started: !!m, finished: !!m?.completedAt };
    }),
  };
}

/** Opens a course for someone signed in to a client account. The first time gives them their own place in it. */
export async function openTraining(actor: Actor, courseId: string): Promise<{ token: string }> {
  const a = await agencyOf(actor.organizationId);
  const id = z.uuid().safeParse(courseId).data;
  const [c] = a && id ? await systemDb().select().from(C).where(and(shown(a.org.id), eq(C.id, id))) : [];
  if (!a || !c || !actor.userId) throw notFound("Course");
  const mine = and(eq(M.courseId, c.id), eq(M.userId, actor.userId), eq(M.clientOrgId, actor.organizationId));
  const m = await withSystemTenant({ organizationId: a.org.id, userId: null }, async (tx) => {
    await tx.insert(M).values({ organizationId: a.org.id, courseId: c.id, name: plainName(actor.userName) || "Learner", email: actor.userEmail?.toLowerCase() ?? null, userId: actor.userId, clientOrgId: actor.organizationId, prospectId: a.prospectId, source: "client" }).onConflictDoNothing();
    return (await tx.select().from(M).where(mine))[0];
  });
  return { token: learnToken(m) };
}

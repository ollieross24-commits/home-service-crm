import "server-only";
import { z } from "zod";
import { and, asc, count, desc, eq, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { courseMembers, coursePosts, coursePostThanks, courses, memberships, outboundProspects, user } from "@/server/db/schema";
import { MAX_REPLIES, MAX_TITLE, MAX_WAITING, MAX_WORDS, PER_PAGE, cleanWords, excerpt, shortName } from "@/lib/course-talk";
import { lessonsOf } from "@/lib/courses";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/html";
import { rateLimit } from "@/server/security/rate-limit";
import { emailStatus, sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import type { Actor } from "../_core/actor";
import { defineCommand } from "../_core/command";
import { notFound, precondition } from "../_core/errors";
import { notifyMembersWithPermission, notifyUser } from "../notifications";
import { agencyQuery, assertAgency, liveAgency } from "../outbound/gate";
import { plainName } from "../outbound/intake";
import { learnUrl, type Course, type Member } from "./index";
import { courseHead, placeOf, stillThere, type Place } from "./learn";

/**
 * The discussion in a course. People taking it write from their own private link and see each other by first name. A
 * course anyone can join lets strangers in, so the first thing a stranger writes waits for the agency's OK, and what
 * members write is shown as plain words: a web address in it is never a link.
 */
const T = coursePosts;
const H = coursePostThanks;
const M = courseMembers;
const C = courses;
type Post = typeof T.$inferSelect;

const titleIn = z.string().max(400).transform((v) => plainName(v, MAX_TITLE)).pipe(z.string().min(4, "Say what it's about in a few words"));
const bodyIn = z.string().max(MAX_WORDS * 2).transform(cleanWords).pipe(z.string().min(2, "Write something first").max(MAX_WORDS, `Keep it under ${MAX_WORDS.toLocaleString("en")} letters`));

// ---- Reading, for everyone ----

const outer = sql.raw(`"course_posts"."id"`);
const shownReplies = sql<number>`(select count(*)::int from course_posts r where r.parent_id = ${outer} and r.shown_at is not null and r.gone_at is null)`;
const waitingReplies = sql<number>`(select count(*)::int from course_posts r where r.parent_id = ${outer} and r.shown_at is null)`;
const helped = sql<number>`(select count(*)::int from course_post_thanks h where h.post_id = ${outer})`;
/** A post somebody took down stays only while there are replies under it. */
const worthShowing = or(isNull(T.goneAt), sql`${shownReplies} > 0`);

const read = (db: Tx, where: SQL | undefined, extra: { me?: string } = {}) =>
  db
    .select({ p: T, member: { id: M.id, name: M.name, prospectId: M.prospectId, mutedAt: M.mutedAt }, staff: user.name, replies: shownReplies, waitingReplies, helped, thanked: extra.me ? sql<boolean>`exists (select 1 from course_post_thanks h where h.post_id = ${outer} and h.member_id = ${extra.me})` : sql<boolean>`false` })
    .from(T)
    .leftJoin(M, eq(M.id, T.memberId))
    .leftJoin(user, eq(user.id, T.userId))
    .where(where)
    .$dynamic();
type Row = Awaited<ReturnType<typeof read>>[number];

const lessonOf = (c: Pick<Course, "sections">, id: string | null) => {
  const l = id ? lessonsOf(c.sections).find((x) => x.id === id) : null;
  return l ? { id: l.id, title: l.title } : null;
};

/** What people taking the course get to know about something somebody wrote. */
const forMember = (p: Place, r: Row) => ({
  id: r.p.id,
  title: r.p.goneAt ? null : r.p.title,
  body: r.p.body,
  by: r.p.goneAt ? null : r.p.byAgency ? (r.staff ?? p.org.name) : r.member ? shortName(r.member.name) : "Someone who left",
  agency: r.p.byAgency,
  mine: r.p.memberId === p.m.id,
  lesson: lessonOf(p.c, r.p.lessonId),
  at: r.p.createdAt.toISOString(),
  pinned: r.p.pinned,
  waiting: !r.p.shownAt,
  replies: r.replies,
  helped: r.helped,
  thanked: r.thanked,
});
export type TalkPost = ReturnType<typeof forMember>;

async function talkPlace(token: string): Promise<Place | null> {
  const p = await placeOf(token);
  return p?.c.talk ? p : null;
}

/** How they'd hear about an answer: in Squall for somebody with an account, by email for everybody else. */
async function alertsOf(p: Place) {
  const how = p.m.userId ? ("app" as const) : p.m.email && (await emailStatus(p.org.id, "course")).connected ? ("email" as const) : null;
  return how && { how, on: p.m.talkAlerts ?? how === "app" };
}
const meOf = async (p: Place) => ({ name: shortName(p.m.name), muted: !!p.m.mutedAt, alerts: await alertsOf(p) });

const visible = (p: Place) => or(isNotNull(T.shownAt), eq(T.memberId, p.m.id));

export async function talkPage(token: string, o: { lesson?: string; page?: number } = {}) {
  const p = await talkPlace(token);
  if (!p) return null;
  const db = systemDb() as unknown as Tx;
  const lesson = lessonOf(p.c, o.lesson ?? null);
  const where = and(eq(T.courseId, p.c.id), isNull(T.parentId), visible(p), worthShowing, lesson ? eq(T.lessonId, lesson.id) : undefined);
  const [{ n }] = await db.select({ n: count() }).from(T).where(where);
  const pages = Math.max(1, Math.ceil(n / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(o.page || 1)));
  const rows = await read(db, where, { me: p.m.id }).orderBy(desc(T.pinned), desc(T.activeAt), desc(T.id)).limit(PER_PAGE).offset((page - 1) * PER_PAGE);
  return { ...courseHead(p), me: await meOf(p), lessons: lessonsOf(p.c.sections).map((l) => ({ id: l.id, title: l.title })), lesson, page, pages, posts: rows.map((r) => ({ ...forMember(p, r), body: excerpt(r.p.body) })) };
}

export async function talkThread(token: string, postId: string) {
  const p = await talkPlace(token);
  const id = z.uuid().safeParse(postId).data;
  if (!p || !id) return null;
  const db = systemDb() as unknown as Tx;
  const [root] = await read(db, and(eq(T.id, id), eq(T.courseId, p.c.id), isNull(T.parentId), visible(p), worthShowing), { me: p.m.id });
  if (!root) return null;
  const replies = await read(db, and(eq(T.parentId, id), visible(p)), { me: p.m.id }).orderBy(asc(T.createdAt), asc(T.id)).limit(MAX_REPLIES);
  return { ...courseHead(p), me: await meOf(p), post: forMember(p, root), replies: replies.map((r) => forMember(p, r)) };
}

// ---- Writing, for people taking the course ----

/** Their place again, held still, so what they may do can't change halfway. */
async function writer(tx: Tx, p: Place) {
  const [m] = await tx.select().from(M).where(eq(M.id, p.m.id)).for("update");
  if (!m) throw notFound("Course");
  if (m.mutedAt) throw precondition(`${p.org.name} turned off writing for you. You can still read everything.`);
  // Somebody the agency knows is trusted from the start. A stranger is once something of theirs has been let through.
  const known = m.source !== "page" || (await tx.select({ id: T.id }).from(T).where(and(eq(T.memberId, m.id), isNotNull(T.shownAt))).limit(1)).length > 0;
  if (!known) {
    const [{ n }] = await tx.select({ n: count() }).from(T).where(and(eq(T.memberId, m.id), isNull(T.shownAt)));
    if (n >= MAX_WAITING) throw precondition(`${p.org.name} hasn't looked at what you wrote yet. You can write more once they have.`);
  }
  return { m, shownAt: known ? new Date() : null };
}

async function tellAgency(p: Place, m: Member, postId: string, what: { reply: boolean; title: string | null; waiting: boolean }) {
  // Strangers can write here, so a flood of posts can't become a flood of emails. The course's list has them all.
  if (!(await rateLimit(`course-talk-agency:${p.c.id}`, 20, 3600))) return;
  const n = {
    type: "course.talk",
    title: `${m.name} ${what.reply ? "replied" : "wrote"} in ${p.c.title}`,
    body: [what.title, what.waiting ? "Nobody else sees it until you say it's OK." : null].filter(Boolean).join("\n") || undefined,
    link: `/outbound/courses/${p.c.id}/talk/${postId}`,
  };
  try {
    // Whoever made the course, unless they've left the team since.
    const [maker] = p.c.createdBy ? await systemDb().select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, p.org.id), eq(memberships.userId, p.c.createdBy), eq(memberships.status, "active"))) : [];
    await (maker ? notifyUser(p.org.id, maker.id, n) : notifyMembersWithPermission(p.org.id, "leads.edit", n));
  } catch (e) {
    console.error(e);
  }
}

const postIn = z.object({ title: titleIn, body: bodyIn, lessonId: z.string().max(12).optional(), alerts: z.boolean().optional() });
export async function writePost(token: string, raw: z.input<typeof postIn>): Promise<{ id: string; waiting: boolean }> {
  const v = postIn.parse(raw);
  const p = await talkPlace(token);
  if (!p) throw notFound("Course");
  const r = await withSystemTenant({ organizationId: p.org.id, userId: null }, async (tx) => {
    const { m, shownAt } = await writer(tx, p);
    if (v.alerts !== undefined && v.alerts !== m.talkAlerts) await tx.update(M).set({ talkAlerts: v.alerts }).where(eq(M.id, m.id));
    const [post] = await tx.insert(T).values({ organizationId: p.org.id, courseId: p.c.id, memberId: m.id, title: v.title, body: v.body, lessonId: lessonOf(p.c, v.lessonId ?? null)?.id ?? null, shownAt }).returning({ id: T.id });
    return { m, id: post.id, waiting: !shownAt };
  });
  await tellAgency(p, r.m, r.id, { reply: false, title: v.title, waiting: r.waiting });
  return { id: r.id, waiting: r.waiting };
}

/** The post being answered, held still while the reply goes in. */
async function rootFor(tx: Tx, courseId: string | null, organizationId: string, id: string): Promise<Post> {
  const [root] = await tx.select().from(T).where(and(eq(T.id, id), eq(T.organizationId, organizationId), courseId ? eq(T.courseId, courseId) : undefined, isNull(T.parentId))).for("update");
  if (!root) throw notFound("Post");
  const [{ n }] = await tx.select({ n: count() }).from(T).where(eq(T.parentId, id));
  if (n >= MAX_REPLIES) throw precondition("This one is full. Start a new post to go on.");
  return root;
}

const replyIn = z.object({ body: bodyIn });
export async function writeReply(token: string, postId: string, raw: z.input<typeof replyIn>): Promise<{ waiting: boolean }> {
  const v = replyIn.parse(raw);
  const p = await talkPlace(token);
  const id = z.uuid().safeParse(postId).data;
  if (!p || !id) throw notFound("Post");
  const r = await withSystemTenant({ organizationId: p.org.id, userId: null }, async (tx) => {
    const { m, shownAt } = await writer(tx, p);
    const root = await rootFor(tx, p.c.id, p.org.id, id);
    if (!root.shownAt && root.memberId !== m.id) throw notFound("Post");
    await tx.insert(T).values({ organizationId: p.org.id, courseId: p.c.id, parentId: id, memberId: m.id, body: v.body, shownAt });
    if (shownAt) await tx.update(T).set({ activeAt: shownAt }).where(eq(T.id, id));
    return { m, root, waiting: !shownAt };
  });
  await tellAgency(p, r.m, id, { reply: true, title: r.root.title, waiting: r.waiting });
  if (!r.waiting) await tellAuthor(id, r.m.id);
  return { waiting: r.waiting };
}

/** Takes their own words away. A post other people replied to keeps its place, without the words or the name. */
export async function takeDown(token: string, postId: string): Promise<{ whole: boolean }> {
  const p = await talkPlace(token);
  const id = z.uuid().safeParse(postId).data;
  if (!p || !id) throw notFound("Post");
  return withSystemTenant({ organizationId: p.org.id, userId: null }, async (tx) => {
    const [post] = await tx.select().from(T).where(and(eq(T.id, id), eq(T.courseId, p.c.id), eq(T.memberId, p.m.id))).for("update");
    if (!post) throw notFound("Post");
    const others = post.parentId ? [] : await tx.select({ id: T.id }).from(T).where(and(eq(T.parentId, id), sql`${T.memberId} is distinct from ${p.m.id}`)).limit(1);
    if (!others.length) await tx.delete(T).where(eq(T.id, id));
    else await tx.update(T).set({ title: null, body: "", lessonId: null, memberId: null, pinned: false, goneAt: new Date() }).where(eq(T.id, id));
    return { whole: !others.length };
  });
}

export async function sayHelpful(token: string, postId: string, on: boolean) {
  const p = await talkPlace(token);
  const id = z.uuid().safeParse(postId).data;
  if (!p || !id) throw notFound("Post");
  await withSystemTenant({ organizationId: p.org.id, userId: null }, async (tx) => {
    if (!on) return void (await tx.delete(H).where(and(eq(H.postId, id), eq(H.memberId, p.m.id))));
    const [post] = await tx.select({ id: T.id }).from(T).where(and(eq(T.id, id), eq(T.courseId, p.c.id), isNotNull(T.shownAt), isNull(T.goneAt), sql`${T.memberId} is distinct from ${p.m.id}`));
    if (!post) throw notFound("Post");
    await tx.insert(H).values({ postId: id, memberId: p.m.id, organizationId: p.org.id }).onConflictDoNothing();
  });
}

export async function setTalkAlerts(token: string, on: boolean) {
  // Works while the discussion is off too, so the link in an email can always stop the next one.
  const p = await placeOf(token);
  if (!p) throw notFound("Course");
  await withSystemTenant({ organizationId: p.org.id, userId: null }, (tx) => tx.update(M).set({ talkAlerts: on }).where(eq(M.id, p.m.id)));
}

/**
 * Tells whoever wrote a post that there's an answer, if they asked for that. At most once an hour for each post and
 * five times a day for each person. The email holds nothing anybody typed, not even the title: a stranger can join with
 * somebody else's address, and it goes out in the agency's name.
 */
async function tellAuthor(rootId: string, by: string | null) {
  try {
    const db = systemDb() as unknown as Tx;
    const [r] = await db.select({ root: T, m: M, c: C }).from(T).innerJoin(M, eq(M.id, T.memberId)).innerJoin(C, eq(C.id, T.courseId)).where(eq(T.id, rootId));
    if (!r || r.m.endedAt || r.m.id === by || !r.root.shownAt || r.root.goneAt || !r.c.live || !r.c.talk) return;
    if (!(r.m.talkAlerts ?? !!r.m.userId)) return;
    const org = await liveAgency(db, r.c.organizationId);
    if (!org) return;
    if (r.m.userId) {
      if (!r.c.forClients || !r.m.clientOrgId || !(await stillThere(db, org.id, r.m.clientOrgId, r.m.userId))) return;
      if (await rateLimit(`course-talk:${rootId}`, 1, 3600)) await notifyUser(r.m.clientOrgId, r.m.userId, { type: "training.answer", title: `You have an answer in ${r.c.title}`, body: r.root.title ?? undefined, link: "/training" });
      return;
    }
    if (!r.m.email) return;
    const [p] = r.m.prospectId ? await db.select({ dnd: outboundProspects.dndEmail, email: outboundProspects.email }).from(outboundProspects).where(eq(outboundProspects.id, r.m.prospectId)) : [];
    if (p?.dnd && p.email?.trim().toLowerCase() === r.m.email) return;
    if (!(await rateLimit(`course-talk:${rootId}`, 1, 3600)) || !(await rateLimit(`course-talk-to:${r.m.id}`, 5, 86400))) return;
    const url = `${learnUrl(r.m)}/talk`;
    await sendEmail({
      organizationId: org.id,
      to: r.m.email,
      subject: `You have an answer in ${r.c.title}`,
      category: "course",
      entityType: "course_member",
      entityId: r.m.id,
      html: emailLayout({
        businessName: org.name,
        heading: "You have an answer",
        bodyHtml: `<p>Somebody replied to what you wrote in the discussion of ${escapeHtml(r.c.title)}.</p><p>You get this because you asked to hear about replies. <a href="${escapeHtml(url)}#alerts">Stop these emails</a></p>`,
        action: { label: "Read the reply", url: `${url}/${rootId}` },
      }),
      text: `Somebody replied to what you wrote in the discussion of ${r.c.title}.\n\nRead the reply: ${url}/${rootId}\n\nYou get this because you asked to hear about replies. Stop these emails: ${url}#alerts\n\n${org.name}\n${appUrl()}`,
    });
  } catch (e) {
    console.error(e);
  }
}

// ---- The agency's side ----

const forAgency = (c: Pick<Course, "sections">, r: Row) => ({
  id: r.p.id,
  title: r.p.title,
  body: r.p.body,
  by: r.p.byAgency ? (r.staff ?? "Your team") : (r.member?.name ?? (r.p.goneAt ? null : "Someone who left")),
  agency: r.p.byAgency,
  member: r.member?.id ? { id: r.member.id, prospectId: r.member.prospectId, muted: !!r.member.mutedAt } : null,
  lesson: lessonOf(c, r.p.lessonId)?.title ?? null,
  at: r.p.createdAt.toISOString(),
  pinned: r.p.pinned,
  waiting: !r.p.shownAt,
  gone: !!r.p.goneAt,
  replies: r.replies,
  waitingReplies: r.waitingReplies,
  helped: r.helped,
});
export type AgencyPost = ReturnType<typeof forAgency>;

const LISTED = 200;
export const courseTalk = (actor: Actor, courseId: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [c] = await tx.select().from(C).where(and(eq(C.id, courseId), eq(C.organizationId, actor.organizationId)));
    if (!c) throw notFound("Course");
    const where = and(eq(T.courseId, courseId), eq(T.organizationId, actor.organizationId), isNull(T.parentId));
    const rows = await read(tx, where).orderBy(sql`(${T.shownAt} is null or ${waitingReplies} > 0) desc`, desc(T.pinned), desc(T.activeAt)).limit(LISTED);
    return { total: rows.length, posts: rows.map((r) => ({ ...forAgency(c, r), body: excerpt(r.p.body, 120) })) };
  });

export const talkDetail = (actor: Actor, courseId: string, postId: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const own = eq(T.organizationId, actor.organizationId);
    const [root] = await read(tx, and(eq(T.id, postId), eq(T.courseId, courseId), own, isNull(T.parentId)));
    if (!root) throw notFound("Post");
    const [c] = await tx.select().from(C).where(eq(C.id, courseId));
    const replies = await read(tx, and(eq(T.parentId, postId), own)).orderBy(asc(T.createdAt), asc(T.id)).limit(MAX_REPLIES);
    return { course: { id: c.id, title: c.title, live: c.live, talk: c.talk }, post: forAgency(c, root), replies: replies.map((r) => forAgency(c, r)) };
  });

export const postAsAgency = defineCommand({
  name: "courses.talkPost",
  permission: "leads.edit",
  input: z.object({ courseId: z.uuid(), title: titleIn, body: bodyIn, pinned: z.boolean() }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const [c] = await tx.select({ id: C.id }).from(C).where(and(eq(C.id, v.courseId), eq(C.organizationId, actor.organizationId)));
    if (!c) throw notFound("Course");
    const [r] = await tx.insert(T).values({ organizationId: actor.organizationId, ...v, byAgency: true, userId: actor.userId, shownAt: new Date() }).returning({ id: T.id });
    return r;
  },
});

const answer = defineCommand({
  name: "courses.talkReply",
  permission: "leads.edit",
  input: z.object({ postId: z.uuid(), body: bodyIn }),
  run: async ({ tx, actor }, { postId, body }) => {
    await assertAgency(tx, actor);
    const root = await rootFor(tx, null, actor.organizationId, postId);
    const now = new Date();
    await tx.insert(T).values({ organizationId: actor.organizationId, courseId: root.courseId, parentId: postId, byAgency: true, userId: actor.userId, body, shownAt: now });
    // Answering somebody is saying it's OK.
    await tx.update(T).set({ activeAt: now, ...(root.shownAt ? {} : { shownAt: now }) }).where(eq(T.id, postId));
  },
});
export async function replyAsAgency(actor: Actor, v: { postId: string; body: string }) {
  await answer.orThrow(actor, v);
  await tellAuthor(v.postId, null);
}

const allow = defineCommand({
  name: "courses.talkShow",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const mine = and(eq(T.id, id), eq(T.organizationId, actor.organizationId));
    const [first] = await tx.select({ rootId: sql<string>`coalesce(${T.parentId}, ${T.id})` }).from(T).where(mine);
    if (!first) throw notFound("Post");
    // The post is held before its reply, in the same order as everywhere else.
    const [root] = await tx.select().from(T).where(eq(T.id, first.rootId)).for("update");
    const [p] = await tx.select().from(T).where(mine).for("update");
    if (!root || !p) throw notFound("Post");
    if (p.shownAt) return { tell: null };
    const now = new Date();
    await tx.update(T).set({ shownAt: now }).where(eq(T.id, id));
    await tx.update(T).set({ activeAt: now, ...(root.shownAt ? {} : { shownAt: now }) }).where(eq(T.id, root.id));
    return { tell: p.parentId ? { root: root.id, by: p.memberId } : null };
  },
});
/** Lets everybody see something that was waiting. */
export async function showPost(actor: Actor, id: string) {
  const { tell } = await allow.orThrow(actor, { id });
  if (tell) await tellAuthor(tell.root, tell.by);
}

async function anyPost(tx: Tx, organizationId: string, id: string): Promise<Post> {
  const [p] = await tx.select().from(T).where(and(eq(T.id, id), eq(T.organizationId, organizationId))).for("update");
  if (!p) throw notFound("Post");
  return p;
}

export const pinPost = defineCommand({
  name: "courses.talkPin",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), pinned: z.boolean() }),
  run: async ({ tx, actor }, { id, pinned }) => {
    await assertAgency(tx, actor);
    const p = await anyPost(tx, actor.organizationId, id);
    if (p.parentId || p.goneAt) throw precondition("Only a post can be pinned.");
    await tx.update(T).set({ pinned }).where(eq(T.id, id));
  },
});

export const removePost = defineCommand({
  name: "courses.talkRemove",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await anyPost(tx, actor.organizationId, id);
    await tx.delete(T).where(eq(T.id, id));
  },
});

/** Someone who can't behave can still take the course. */
export const muteMember = defineCommand({
  name: "courses.talkMute",
  permission: "leads.edit",
  input: z.object({ memberId: z.uuid(), muted: z.boolean() }),
  run: async ({ tx, actor }, { memberId, muted }) => {
    await assertAgency(tx, actor);
    const r = await tx.update(M).set({ mutedAt: muted ? new Date() : null }).where(and(eq(M.id, memberId), eq(M.organizationId, actor.organizationId))).returning({ id: M.id });
    if (!r.length) throw notFound("Person");
  },
});

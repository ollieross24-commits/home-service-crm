import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { clientAccounts, courseMembers, coursePosts, courseProgress, courses, organizations, outboundProspects } from "@/server/db/schema";
import { MAX_LESSONS, courseProblem, doneCount, lessonsOf, sectionsInput } from "@/lib/courses";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/html";
import { firstNameOf } from "@/lib/outbound";
import { slugify } from "@/lib/utils";
import { signId } from "@/server/security/signed";
import { emailStatus, sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { can, type Actor } from "../_core/actor";
import { assertTheirs, defineCommand } from "../_core/command";
import { invalid, notFound, precondition } from "../_core/errors";
import { cleanTag } from "../outbound/contacts";
import { agencyQuery, assertAgency, getProspect, recordActivity, type Prospect } from "../outbound/gate";
import { plainName } from "../outbound/intake";
import { mailStopped } from "../outbound/people";
import { assertPictures } from "../outbound/pictures";

/**
 * Courses. The agency writes lessons, then adds people, lets anyone join from a public page, or shows a course inside
 * its client accounts. Each person learns from their own private link. This file is the agency's side; what learners
 * see is in learn.ts.
 */
export const C = courses;
export const M = courseMembers;
export const G = courseProgress;
export type Course = typeof C.$inferSelect;
export type Member = typeof M.$inferSelect;

export const learnPurpose = (keyVersion: number) => `learn:${keyVersion}`;
export const learnToken = (m: Pick<Member, "id" | "keyVersion">) => signId(learnPurpose(m.keyVersion), m.id);
export const learnUrl = (m: Pick<Member, "id" | "keyVersion">) => `${appUrl()}/learn/c/${learnToken(m)}`;

const orNull = <T extends z.ZodType>(s: T) => z.union([s, z.literal("").transform(() => null), z.null()]);
const courseInput = z.object({
  id: z.uuid().optional(),
  title: z.string().trim().min(1, "Name the course").max(120),
  summary: z.string().trim().max(600).transform((v) => v || null),
  slug: z.string().trim().max(80).optional(),
  coverId: orNull(z.uuid()),
  sections: sectionsInput,
  open: z.boolean(),
  forClients: z.boolean(),
  inOrder: z.boolean(),
  passPercent: z.coerce.number({ message: "Enter the pass mark as a percent" }).int("Enter the pass mark as a percent").min(1, "Enter a pass mark from 1 to 100").max(100, "Enter a pass mark from 1 to 100"),
  certificate: z.boolean(),
  /** People taking it can write to each other. */
  talk: z.boolean().default(false),
  tag: z.string().transform((v) => cleanTag(v) || null),
});
export type CourseInput = z.input<typeof courseInput>;

async function courseRow(tx: Tx, organizationId: string, id: string): Promise<Course> {
  const [c] = await tx.select().from(C).where(and(eq(C.id, id), eq(C.organizationId, organizationId))).for("update");
  if (!c) throw notFound("Course");
  return c;
}

async function freeKey(tx: Tx, organizationId: string, title: string) {
  const base = slugify(title).slice(0, 40).replace(/-+$/, "").replaceAll("-", "_") || "course";
  const taken = new Set((await tx.select({ key: C.key }).from(C).where(eq(C.organizationId, organizationId))).map((x) => x.key));
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  return key;
}
const suffix = () => randomBytes(3).toString("hex");

export const saveCourse = defineCommand({
  name: "courses.save",
  permission: "leads.edit",
  input: courseInput,
  run: async ({ tx, actor }, { id, slug, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    await assertPictures(tx, org, [{ id: v.coverId }, ...lessonsOf(v.sections).map((l) => ({ id: l.image }))]);
    const address = slug ? slugify(slug).slice(0, 60) : "";
    if (slug && address.length < 3) throw invalid("Use at least 3 letters or numbers in the address", { slug: ["Use at least 3 letters or numbers"] });
    if (address) {
      // Asked across every business, because the address is shared by all of them.
      const [other] = await systemDb().select({ id: C.id }).from(C).where(eq(C.slug, address));
      if (other && other.id !== id) throw invalid("That address is taken. Try another one.", { slug: ["That address is taken"] });
    }
    if (id) {
      const c = await courseRow(tx, org, id);
      const problem = c.live ? courseProblem(v) : null;
      if (problem) throw precondition(`${problem}. People can see this course, so it has to stay complete.`);
      const [r] = await tx.update(C).set({ ...v, ...(address ? { slug: address } : {}) }).where(eq(C.id, id)).returning({ id: C.id, slug: C.slug });
      return r;
    }
    const [{ n }] = await tx.select({ n: count() }).from(C).where(eq(C.organizationId, org));
    if (n >= 100) throw precondition("You have 100 courses. Delete one first.");
    const [r] = await tx
      .insert(C)
      .values({ organizationId: org, ...v, key: await freeKey(tx, org, v.title), slug: address || `${slugify(v.title).slice(0, 40).replace(/-+$/, "") || "course"}-${suffix()}`, createdBy: actor.userId })
      .returning({ id: C.id, slug: C.slug });
    return r;
  },
});

export const setCourseLive = defineCommand({
  name: "courses.setLive",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), live: z.boolean() }),
  run: async ({ tx, actor }, { id, live }) => {
    await assertAgency(tx, actor);
    const c = await courseRow(tx, actor.organizationId, id);
    const problem = live ? courseProblem(c) : null;
    if (problem) throw precondition(`${problem}.`);
    await tx.update(C).set({ live }).where(eq(C.id, id));
  },
});

export const copyCourse = defineCommand({
  name: "courses.copy",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const { id: _id, createdAt: _c, updatedAt: _u, ...c } = await courseRow(tx, actor.organizationId, id);
    const title = `${c.title.slice(0, 110)} (copy)`;
    const [r] = await tx
      .insert(C)
      .values({ ...c, title, key: await freeKey(tx, actor.organizationId, title), slug: `${c.slug.slice(0, 50)}-${suffix()}`, live: false, createdBy: actor.userId })
      .returning({ id: C.id });
    return r;
  },
});

export const deleteCourse = defineCommand({
  name: "courses.delete",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await courseRow(tx, actor.organizationId, id);
    await tx.delete(C).where(eq(C.id, id));
  },
});

// ---- People ----

/**
 * Finds the place someone already has in a course, or gives them one. People are matched by the prospect they are, then
 * by email. A place that belongs to somebody signed in to a client account is never matched: it's theirs alone.
 * Someone joining from the public page is matched by email only, because anyone can type anyone's phone number.
 */
export async function enroll(tx: Tx, c: Pick<Course, "id" | "organizationId">, who: { name: string; email: string | null; prospectId: string | null; source: "page" | "added" | "message" | "order" }): Promise<{ member: Member; isNew: boolean; /** A place that had ended is open again. */ back: boolean }> {
  const mine = and(eq(M.courseId, c.id), eq(M.organizationId, c.organizationId), sql`${M.userId} is null`);
  const find = async () => {
    const [byEmail] = who.email ? await tx.select().from(M).where(and(mine, eq(M.email, who.email))) : [];
    if (byEmail) return byEmail;
    // Someone with the same record but another address is a different person at that business.
    const [byRecord] = who.prospectId && who.source !== "page" && who.source !== "order" ? await tx.select().from(M).where(and(mine, eq(M.prospectId, who.prospectId), sql`${M.email} is null`)).orderBy(asc(M.joinedAt)).limit(1) : [];
    return byRecord ?? null;
  };
  const old = await find();
  if (old) {
    const back = !!old.endedAt && (who.source === "order" || who.source === "added");
    const set = { ...(!old.prospectId && who.prospectId ? { prospectId: who.prospectId } : {}), ...(!old.email && who.email ? { email: who.email } : {}),
      // They paid again, or the agency put them back.
      ...(back ? { endedAt: null } : {}) };
    if (!Object.keys(set).length) return { member: old, isNew: false, back };
    const [m] = await tx.update(M).set(set).where(eq(M.id, old.id)).returning();
    return { member: m, isNew: false, back };
  }
  const [m] = await tx.insert(M).values({ organizationId: c.organizationId, courseId: c.id, ...who }).onConflictDoNothing().returning();
  if (m) return { member: m, isNew: true, back: false };
  const other = await find();
  if (!other) throw precondition("That didn't go through. Try again.");
  return { member: other, isNew: false, back: false };
}

export const addCourseMember = defineCommand({
  name: "courses.addMember",
  permission: "leads.edit",
  input: z.object({ courseId: z.uuid(), name: z.string().trim().max(80), email: z.union([z.literal("").transform(() => null), z.string().trim().toLowerCase().pipe(z.email("Enter their email"))]), prospectId: orNull(z.uuid()).default(null) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const c = await courseRow(tx, actor.organizationId, v.courseId);
    // Someone already in the list is the same person here, so their record shows how the course went.
    const [known] = !v.prospectId && v.email ? await tx.select({ id: outboundProspects.id }).from(outboundProspects).where(and(eq(outboundProspects.organizationId, actor.organizationId), sql`lower(${outboundProspects.email}) = ${v.email}`)).orderBy(asc(outboundProspects.createdAt)).limit(1) : [];
    if (known) await assertTheirs(tx, actor, known.id, "Somebody else on your team is working with them.");
    const prospectId = v.prospectId ?? known?.id ?? null;
    const p = prospectId ? await getProspect(tx, actor, prospectId) : null;
    const name = plainName(v.name) || plainName(p?.contactName) || plainName(p?.company);
    if (name.length < 2) throw invalid("Enter their name", { name: ["Enter their name"] });
    const { member, isNew } = await enroll(tx, c, { name, email: v.email ?? p?.email?.trim().toLowerCase() ?? null, prospectId: p?.id ?? null, source: "added" });
    if (isNew && p) await recordActivity(tx, actor, p.id, { kind: "course", title: `Added to ${c.title}`, link: `/outbound/courses/${c.id}?tab=people` });
    return { id: member.id, name: member.name, isNew, url: learnUrl(member) };
  },
});

export async function courseOf(tx: Tx, organizationId: string, id: string): Promise<Course> {
  const [c] = await tx.select().from(C).where(and(eq(C.id, id), eq(C.organizationId, organizationId)));
  if (!c) throw notFound("Course");
  return c;
}

/** Gives a prospect a place in a course, or gives back one that ended. Says whether anything changed. */
export async function givePlace(tx: Tx, c: Course, p: Prospect): Promise<boolean> {
  // An address a visitor typed on this record may be somebody else's, so the place isn't tied to it.
  const email = p.unchecked.includes("email") ? null : p.email?.trim().toLowerCase() || null;
  const { isNew, back } = await enroll(tx, c, { name: plainName(p.contactName) || plainName(p.company) || "Learner", email, prospectId: p.id, source: "added" });
  return isNew || back;
}

/** Closes their place. What they did is kept, for when they get it back. Places in client accounts aren't theirs to lose here. */
export async function endPlace(tx: Tx, c: Course, prospectId: string): Promise<boolean> {
  const gone = await tx.update(M).set({ endedAt: new Date() }).where(and(eq(M.organizationId, c.organizationId), eq(M.courseId, c.id), eq(M.prospectId, prospectId), sql`${M.userId} is null and ${M.endedAt} is null`)).returning({ id: M.id });
  return gone.length > 0;
}

async function memberRow(tx: Tx, organizationId: string, id: string): Promise<Member> {
  const [m] = await tx.select().from(M).where(and(eq(M.id, id), eq(M.organizationId, organizationId))).for("update");
  if (!m) throw notFound("Person");
  return m;
}

export const removeCourseMember = defineCommand({
  name: "courses.removeMember",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await memberRow(tx, actor.organizationId, id);
    await tx.delete(M).where(eq(M.id, id));
  },
});

/** Someone in a client account has their own way in. The agency sees how far they got, and never gets a link as them. */
const notInApp = (m: Member) => {
  if (m.userId) throw precondition("They open it from their own account, so there's no link to give out.");
  if (m.endedAt) throw precondition("Their place has ended, so their link is off. Add them again to give them their place back.");
};

/** A new private link. The old one stops working. */
export const newCourseLink = defineCommand({
  name: "courses.newLink",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    notInApp(await memberRow(tx, actor.organizationId, id));
    const [m] = await tx.update(M).set({ keyVersion: sql`${M.keyVersion} + 1` }).where(eq(M.id, id)).returning();
    return { url: learnUrl(m) };
  },
});

/** Sends someone their own link, from the business's own address. Only when a person asks for it. */
export async function sendCourseLink(org: { id: string; name: string }, c: Pick<Course, "title">, m: Member): Promise<string | null> {
  if (!m.email) return "There's no email address for them.";
  const first = firstNameOf(m.name);
  const r = await sendEmail({
    organizationId: org.id,
    to: m.email,
    subject: `Your link to ${c.title}`,
    category: "course",
    entityType: "course_member",
    entityId: m.id,
    html: emailLayout({
      businessName: org.name,
      heading: c.title,
      bodyHtml: `<p>${/[:/@<>{}]|\w\.\w{2}/.test(first) ? "Hi there" : `Hi ${escapeHtml(first)}`},</p><p>Here's your own link to the course. It remembers how far you got, so keep it to yourself.</p>`,
      action: { label: "Open the course", url: learnUrl(m) },
    }),
    text: `Here's your own link to ${c.title}. It remembers how far you got, so keep it to yourself.\n\n${learnUrl(m)}\n\n${org.name}`,
  });
  return r.status === "sent" ? null : r.error ?? "It didn't go out.";
}

export async function emailCourseLink(actor: Actor, id: string) {
  const { c, m, stopped } = await agencyQuery(actor, "leads.edit", async (tx) => {
    const m = await memberRow(tx, actor.organizationId, z.uuid().parse(id));
    notInApp(m);
    const [c] = await tx.select().from(C).where(eq(C.id, m.courseId));
    return { c, m, stopped: !!m.email && (await mailStopped(tx, actor.organizationId, m.email)) };
  });
  if (!c.live) throw precondition("Turn the course on first. Their link doesn't open anything yet.");
  if (stopped) throw precondition("They asked not to get emails from you. Copy their link and send it another way.");
  const error = await sendCourseLink({ id: actor.organizationId, name: actor.organizationName }, c, m);
  if (error) throw precondition(error);
}

// ---- In messages ----

/** {{course.key}} in a message: each person's own link. Getting the message is what gives them the course. */
export async function courseVars(tx: Tx, org: { id: string }, p: Prospect, keys: string[], preview: boolean): Promise<Record<string, string>> {
  if (!keys.length) return {};
  const rows = await tx.select().from(C).where(and(eq(C.organizationId, org.id), eq(C.live, true), inArray(C.key, keys)));
  const out: Record<string, string> = {};
  for (const c of rows) {
    if (preview) out[`course.${c.key}`] = `${appUrl()}/learn/c/their-own-link`;
    else {
      // A place the business gave them doesn't go to an address or number that only a visitor says is theirs.
      if (p.unchecked.length) {
        const [given] = await tx.select({ id: M.id }).from(M).where(and(eq(M.courseId, c.id), eq(M.organizationId, org.id), eq(M.prospectId, p.id), isNull(M.email), inArray(M.source, ["added", "order"]))).limit(1);
        if (given) continue;
      }
      const { member } = await enroll(tx, c, { name: plainName(p.contactName) || plainName(p.company) || "Learner", email: p.email?.trim().toLowerCase() || null, prospectId: p.id, source: "message" });
      out[`course.${c.key}`] = learnUrl(member);
    }
  }
  return out;
}
export const liveCourseKeys = (tx: Tx, organizationId: string) => tx.select({ key: C.key, name: C.title }).from(C).where(and(eq(C.organizationId, organizationId), eq(C.live, true))).orderBy(asc(C.title));

// ---- Reading ----

export const listCourses = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const rows = await tx.select().from(C).where(eq(C.organizationId, actor.organizationId)).orderBy(desc(C.live), desc(C.createdAt));
    const counts = await tx.select({ courseId: M.courseId, people: count(), started: count(M.lastSeenAt), finished: count(M.completedAt) }).from(M).where(eq(M.organizationId, actor.organizationId)).groupBy(M.courseId);
    // Posts from people taking it that nobody has answered, or that wait for an OK.
    const open = await tx.select({ courseId: coursePosts.courseId, n: count() }).from(coursePosts).where(and(eq(coursePosts.organizationId, actor.organizationId), eq(coursePosts.byAgency, false), isNull(coursePosts.goneAt), sql`(${coursePosts.shownAt} is null or (${coursePosts.parentId} is null and not exists (select 1 from course_posts r where r.parent_id = "course_posts"."id" and r.shown_at is not null)))`)).groupBy(coursePosts.courseId);
    return rows.map((c) => {
      const n = counts.find((x) => x.courseId === c.id);
      return { id: c.id, key: c.key, title: c.title, slug: c.slug, live: c.live, open: c.open, forClients: c.forClients, sections: c.sections, people: n?.people ?? 0, started: n?.started ?? 0, finished: n?.finished ?? 0, toAnswer: c.talk ? (open.find((x) => x.courseId === c.id)?.n ?? 0) : 0 };
    });
  });

export const PEOPLE_SHOWN = 500;
export const courseDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [course] = await tx.select().from(C).where(and(eq(C.id, id), eq(C.organizationId, actor.organizationId)));
    if (!course) throw notFound("Course");
    const [people, [{ total }], perLesson] = await Promise.all([
      tx.select().from(M).where(and(eq(M.courseId, id), eq(M.organizationId, actor.organizationId))).orderBy(sql`${M.lastSeenAt} desc nulls last`, desc(M.joinedAt)).limit(PEOPLE_SHOWN),
      tx.select({ total: count() }).from(M).where(and(eq(M.courseId, id), eq(M.organizationId, actor.organizationId))),
      tx.select({ lessonId: G.lessonId, done: count() }).from(G).innerJoin(M, eq(M.id, G.memberId)).where(and(eq(M.courseId, id), eq(M.organizationId, actor.organizationId), isNotNull(G.doneAt))).groupBy(G.lessonId),
    ]);
    const progress = people.length ? await tx.select().from(G).where(and(eq(G.organizationId, actor.organizationId), inArray(G.memberId, people.map((m) => m.id)))).limit(PEOPLE_SHOWN * MAX_LESSONS) : [];
    const orgs = [...new Set(people.map((m) => m.clientOrgId).filter((x): x is string => !!x))];
    // A client's business isn't the agency's to read, so only its name comes from outside this account.
    const names = orgs.length ? await systemDb().select({ id: organizations.id, name: organizations.name }).from(clientAccounts).innerJoin(organizations, eq(organizations.id, clientAccounts.clientOrgId)).where(and(eq(clientAccounts.organizationId, actor.organizationId), inArray(organizations.id, orgs))) : [];
    return {
      course,
      total,
      doneByLesson: Object.fromEntries(perLesson.map((x) => [x.lessonId, x.done])),
      people: people.map((m) => {
        const rows = progress.filter((g) => g.memberId === m.id);
        return {
          id: m.id, name: m.name, email: m.email, prospectId: m.prospectId, source: m.source,
          // Whoever has the link can take the course as them, so people who can only look don't get it.
          url: m.userId || m.endedAt || !can(actor, "leads.edit") ? null : learnUrl(m),
          ended: !!m.endedAt,
          business: names.find((o) => o.id === m.clientOrgId)?.name ?? null,
          joinedAt: m.joinedAt, lastSeenAt: m.lastSeenAt, completedAt: m.completedAt,
          done: doneCount(course.sections, new Set(rows.filter((g) => g.doneAt).map((g) => g.lessonId))),
          lessons: rows.map((g) => ({ id: g.lessonId, doneAt: g.doneAt, score: g.score, tries: g.tries })),
        };
      }),
      canEmail: (await emailStatus(actor.organizationId)).connected,
    };
  });

/** Just the names, for menus in messages and workflows. */
export const courseNames = (actor: Actor) =>
  agencyQuery(actor, "leads.view", (tx) => tx.select({ id: C.id, key: C.key, name: C.title, live: C.live }).from(C).where(eq(C.organizationId, actor.organizationId)).orderBy(asc(C.title)));

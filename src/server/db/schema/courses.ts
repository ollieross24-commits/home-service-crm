// Courses an agency writes for its clients and prospects: the lessons, who's taking them, and how far each person got.
import { type AnyPgColumn, boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Section } from "@/lib/courses";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";
import { outboundImages } from "./pages";
import { outboundProspects } from "./outbound";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export const courses = pgTable(
  "courses",
  {
    id: id(),
    organizationId: org(),
    title: text("title").notNull(),
    summary: text("summary"),
    /** The public address: /learn/{slug}. Unique across every business. */
    slug: text("slug").notNull(),
    /** What it's called in a message: {{course.key}} becomes that person's own link. */
    key: text("key").notNull(),
    coverId: uuid("cover_id").references(() => outboundImages.id, { onDelete: "set null" }),
    sections: jsonb("sections").$type<Section[]>().notNull().default([]),
    /** Nobody outside can open it until this is on. */
    live: boolean("live").notNull().default(false),
    /** Anyone can join from the public page. Off: only people the agency adds. */
    open: boolean("open").notNull().default(false),
    /** Shows under Training in every client account. */
    forClients: boolean("for_clients").notNull().default(false),
    /** Lessons open one after another. */
    inOrder: boolean("in_order").notNull().default(false),
    /** Share of quiz answers that must be right, in percent. */
    passPercent: integer("pass_percent").notNull().default(80),
    certificate: boolean("certificate").notNull().default(false),
    /** People taking it can ask questions and answer each other. */
    talk: boolean("talk").notNull().default(false),
    /** Put on prospects who join from the public page. */
    tag: text("tag"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("courses_slug_uq").on(t.slug), uniqueIndex("courses_key_uq").on(t.organizationId, t.key)],
);

export const courseMembers = pgTable(
  "course_members",
  {
    id: id(),
    organizationId: org(),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "set null" }),
    /** Someone taking it from inside a client account. They sign in with Squall, so their email isn't matched to anyone. */
    userId: uuid("user_id").references(() => user.id, { onDelete: "cascade" }),
    /** The client account they opened it from. */
    clientOrgId: uuid("client_org_id").references(() => organizations.id, { onDelete: "cascade" }),
    /** page | added | message | client | order */
    source: text("source").notNull(),
    /** Goes up when their link is replaced, which ends the old one. */
    keyVersion: integer("key_version").notNull().default(1),
    joinedAt: tstz("joined_at").notNull().defaultNow(),
    lastSeenAt: tstz("last_seen_at"),
    completedAt: tstz("completed_at"),
    /** They stopped paying for it. What they did is kept, in case they come back. */
    endedAt: tstz("ended_at"),
    /** Hears about answers to their own posts. Empty until they choose. */
    talkAlerts: boolean("talk_alerts"),
    /** Can read the discussion but not write in it. */
    mutedAt: tstz("muted_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("course_members_email_uq").on(t.courseId, t.email).where(sql`${t.userId} is null and ${t.email} is not null`),
    uniqueIndex("course_members_user_uq").on(t.courseId, t.userId, t.clientOrgId).where(sql`${t.userId} is not null`),
    index("course_members_org_idx").on(t.organizationId, t.courseId),
    index("course_members_prospect_idx").on(t.prospectId),
  ],
);

/** One line for each lesson someone finished or tried the quiz of. */
export const courseProgress = pgTable(
  "course_progress",
  {
    memberId: uuid("member_id").notNull().references(() => courseMembers.id, { onDelete: "cascade" }),
    lessonId: text("lesson_id").notNull(),
    organizationId: org(),
    doneAt: tstz("done_at"),
    /** Best quiz result, in percent. */
    score: integer("score"),
    tries: integer("tries").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.lessonId] }), index("course_progress_org_idx").on(t.organizationId)],
);

/** What people write in a course's discussion. A reply has a parent, a post has a title. */
export const coursePosts = pgTable(
  "course_posts",
  {
    id: id(),
    organizationId: org(),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => coursePosts.id, { onDelete: "cascade" }),
    /** Who wrote it. Empty once they've left the course, so their name goes with them. */
    memberId: uuid("member_id").references(() => courseMembers.id, { onDelete: "set null" }),
    /** Written by the agency, by this person. */
    byAgency: boolean("by_agency").notNull().default(false),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    lessonId: text("lesson_id"),
    title: text("title"),
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    /** When everybody could see it. Empty while it waits for the agency's OK. */
    shownAt: tstz("shown_at"),
    /** Taken down by whoever wrote it, while the replies stay. */
    goneAt: tstz("gone_at"),
    /** The last thing that happened under a post. */
    activeAt: tstz("active_at").notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [index("course_posts_course_idx").on(t.courseId, t.activeAt), index("course_posts_parent_idx").on(t.parentId, t.createdAt), index("course_posts_member_idx").on(t.memberId), index("course_posts_org_idx").on(t.organizationId)],
);

/** Who found something helpful. */
export const coursePostThanks = pgTable(
  "course_post_thanks",
  {
    postId: uuid("post_id").notNull().references(() => coursePosts.id, { onDelete: "cascade" }),
    memberId: uuid("member_id").notNull().references(() => courseMembers.id, { onDelete: "cascade" }),
    organizationId: org(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.memberId] }), index("course_post_thanks_member_idx").on(t.memberId), index("course_post_thanks_org_idx").on(t.organizationId)],
);

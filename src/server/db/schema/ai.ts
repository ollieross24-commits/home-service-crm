// What each business has taught Squall's AI, and what people asked it.
import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { FollowUp, SitePageRead } from "@/lib/ai-training";
import type { StoredOutlook } from "@/lib/ai-outlook";
import type { ChatItem, MainNote } from "@/lib/ai-chat";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";

/** One row per business: where the training stands. */
export const aiProfiles = pgTable("ai_profiles", {
  organizationId: uuid("organization_id").primaryKey().references(() => organizations.id, { onDelete: "cascade" }),
  website: text("website"),
  siteReadAt: tstz("site_read_at"),
  sitePages: jsonb("site_pages").$type<SitePageRead[]>().notNull().default([]),
  /** Questions the owner chose to skip, by key. */
  skipped: text("skipped").array().notNull().default([]),
  /** Questions the AI came up with itself. */
  followUps: jsonb("follow_ups").$type<FollowUp[]>().notNull().default([]),
  /** What the AI expects of the coming year. The amounts are worked out from it each time, never by the AI. */
  outlook: jsonb("outlook").$type<StoredOutlook>(),
  ...timestamps(),
});

/** Everything the AI was told about a business. Each one was typed or approved by a person. */
export const aiNotes = pgTable(
  "ai_notes",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** answer (to a question) | website | rule */
    kind: text("kind").$type<"answer" | "website" | "rule">().notNull(),
    /** The question it answers, or the topic it belongs to. */
    key: text("key"),
    question: text("question"),
    body: text("body").notNull(),
    /** The page it came from. */
    source: text("source"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    index("ai_notes_org_idx").on(t.organizationId, t.createdAt),
    uniqueIndex("ai_notes_answer_uq")
      .on(t.organizationId, t.key)
      .where(sql`${t.kind} = 'answer'`),
  ],
);

/** A person's own conversation with the assistant in one business. Nobody else can open it. */
export const aiChats = pgTable(
  "ai_chats",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    items: jsonb("items").$type<ChatItem[]>().notNull().default([]),
    ...timestamps(),
  },
  (t) => [uniqueIndex("ai_chats_org_user_uq").on(t.organizationId, t.userId)],
);

/**
 * Who may use the AI besides Squall's owners. A Squall owner gives it to one person at a time in the admin console, and
 * taking the row away takes everything the AI does away with it.
 */
export const aiAccess = pgTable("ai_access", {
  userId: uuid("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  grantedBy: uuid("granted_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

/**
 * One account's main AI: the conversation about all of its businesses, and what it was asked to remember. It belongs to
 * a person and not to a business, so only the server can reach it, always by that person's id.
 */
export const aiMains = pgTable("ai_mains", {
  userId: uuid("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  items: jsonb("items").$type<ChatItem[]>().notNull().default([]),
  notes: jsonb("notes").$type<MainNote[]>().notNull().default([]),
  ...timestamps(),
});

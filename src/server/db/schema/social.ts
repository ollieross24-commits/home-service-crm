// Social posts a business plans for its own pages, and where it posts.
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import type { LinkKind, Network, Posted, Problems, Versions } from "@/lib/social";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";

export const socialPosts = pgTable(
  "social_posts",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** The words every network gets, unless `versions` has its own for one. */
    body: text("body").notNull().default(""),
    versions: jsonb("versions").$type<Versions>().notNull().default({}),
    networks: jsonb("networks").$type<Network[]>().notNull().default([]),
    /** Ids in `files` with entity type "social", in the order they show. */
    pictures: jsonb("pictures").$type<string[]>().notNull().default([]),
    linkKind: text("link_kind").$type<LinkKind>().notNull().default("none"),
    link: text("link"),
    /** Empty while it's only an idea. */
    scheduledAt: tstz("scheduled_at"),
    /** Hand it to the business's own Make or Zapier when it's time, on the networks set up for that. */
    auto: boolean("auto").notNull().default(false),
    /** 0 = once. Otherwise the next copy is planned this many weeks later, once this one is up everywhere. */
    repeatWeeks: integer("repeat_weeks").notNull().default(0),
    /** The copy that followed this one, so undoing and redoing "posted" doesn't make a second. */
    nextId: uuid("next_id"),
    posted: jsonb("posted").$type<Posted>().notNull().default({}),
    /** Why automatic posting didn't work, by network. */
    problems: jsonb("problems").$type<Problems>().notNull().default({}),
    /** When its time was handled: a reminder went out, or it was handed on. Set once per planned time. */
    remindedAt: tstz("reminded_at"),
    doneAt: tstz("done_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    index("social_posts_org_idx").on(t.organizationId, t.scheduledAt),
    index("social_posts_due_idx").on(t.scheduledAt).where(sql`${t.remindedAt} is null and ${t.doneAt} is null and ${t.scheduledAt} is not null`),
  ],
);

export const socialSettings = pgTable("social_settings", {
  organizationId: uuid("organization_id").primaryKey().references(() => organizations.id, { onDelete: "cascade" }),
  /** The ones ticked on a new post. */
  networks: jsonb("networks").$type<Network[]>().notNull().default([]),
  /** The address of the business's page on each. */
  pages: jsonb("pages").$type<Partial<Record<Network, string>>>().notNull().default({}),
  /** Tracked link codes, one per network, so quote requests show which posts they came from. */
  links: jsonb("links").$type<Partial<Record<Network, string>>>().notNull().default({}),
  ...timestamps(),
});

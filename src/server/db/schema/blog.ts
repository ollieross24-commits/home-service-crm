// The agency's blog: how it looks, the posts, and visits per day.
import { date, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { PageStyle } from "@/lib/landing-pages";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { outboundBookingTypes } from "./bookings";
import { organizations } from "./core";
import { outboundImages, outboundPages } from "./pages";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** One per business. */
export const outboundBlogs = pgTable(
  "outbound_blogs",
  {
    id: id(),
    organizationId: org(),
    title: text("title").notNull(),
    /** The address: /blog/<slug>. Unique across every business. */
    slug: text("slug").notNull(),
    intro: text("intro"),
    style: jsonb("style").$type<PageStyle>().notNull(),
    /** What comes after each post: a form right there, or a button to a page or to pick a time. At most one of the two. */
    nextPageId: uuid("next_page_id").references(() => outboundPages.id, { onDelete: "set null" }),
    bookingId: uuid("booking_id").references(() => outboundBookingTypes.id, { onDelete: "set null" }),
    nextTitle: text("next_title"),
    nextBody: text("next_body"),
    nextButton: text("next_button"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_blogs_org_uq").on(t.organizationId), uniqueIndex("outbound_blogs_slug_uq").on(t.slug)],
);

export const outboundPosts = pgTable(
  "outbound_posts",
  {
    id: id(),
    organizationId: org(),
    title: text("title").notNull(),
    /** The address inside the blog. */
    slug: text("slug").notNull(),
    /** Addresses it had while people could read it. They lead to the one it has now. */
    oldSlugs: jsonb("old_slugs").$type<string[]>().notNull().default([]),
    /** Shown in the list, on Google and when the link is shared. Empty: the first words of the post. */
    summary: text("summary"),
    /** Plain words with a little formatting. See lib/blog.ts. */
    body: text("body").notNull().default(""),
    coverId: uuid("cover_id").references(() => outboundImages.id, { onDelete: "set null" }),
    coverAlt: text("cover_alt"),
    topic: text("topic"),
    author: text("author"),
    /** Null: a draft. Ahead of now: it shows by itself once that moment comes. */
    publishedAt: tstz("published_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_posts_slug_uq").on(t.organizationId, t.slug), index("outbound_posts_org_idx").on(t.organizationId, t.publishedAt)],
);

/** Visits per day. No cookies and nothing about who visited. */
export const outboundPostDays = pgTable(
  "outbound_post_days",
  {
    organizationId: org(),
    postId: uuid("post_id").notNull().references(() => outboundPosts.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.postId, t.day] }), index("outbound_post_days_org_idx").on(t.organizationId)],
);

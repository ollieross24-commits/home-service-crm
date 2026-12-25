// Landing pages and forms for the outbound agency, what people sent in, and the pictures on them.
import { boolean, date, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Block, PageForm, PageStyle } from "@/lib/landing-pages";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";
import { outboundLists, outboundProspects } from "./outbound";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export const outboundPages = pgTable(
  "outbound_pages",
  {
    id: id(),
    organizationId: org(),
    /** page | form. A form is a page that is only its form, made to sit inside another site. */
    kind: text("kind").notNull().default("page"),
    name: text("name").notNull(),
    /** The address: /l/<slug>. Unique across every business. */
    slug: text("slug").notNull(),
    blocks: jsonb("blocks").$type<Block[]>().notNull().default([]),
    form: jsonb("form").$type<PageForm>().notNull(),
    style: jsonb("style").$type<PageStyle>().notNull(),
    /** Nobody outside can see it until this is on. */
    live: boolean("live").notNull().default(false),
    /** Let search engines list it. */
    listed: boolean("listed").notNull().default(false),
    description: text("description"),
    pixelId: text("pixel_id"),
    /** What happens to a new prospect from here. */
    tag: text("tag"),
    listId: uuid("list_id").references(() => outboundLists.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_pages_slug_uq").on(t.slug), index("outbound_pages_org_idx").on(t.organizationId, t.createdAt)],
);

/**
 * Two versions of one page, shown to half the visitors each. Everything that comes in belongs to the page itself. The
 * other version is a page of its own that only lends its words.
 */
export const outboundPageTests = pgTable(
  "outbound_page_tests",
  {
    id: id(),
    organizationId: org(),
    pageId: uuid("page_id").notNull().references(() => outboundPages.id, { onDelete: "cascade" }),
    otherId: uuid("other_id").references(() => outboundPages.id, { onDelete: "set null" }),
    viewsA: integer("views_a").notNull().default(0),
    viewsB: integer("views_b").notNull().default(0),
    /** Null while version B is still being written. */
    startedAt: tstz("started_at"),
    endedAt: tstz("ended_at"),
    /** a | b. Which one was kept. */
    kept: text("kept"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("outbound_page_tests_open_uq").on(t.pageId).where(sql`ended_at is null`),
    index("outbound_page_tests_other_idx").on(t.otherId),
    index("outbound_page_tests_org_idx").on(t.organizationId),
  ],
);

/** Visits per day. No cookies and nothing about who visited. */
export const outboundPageDays = pgTable(
  "outbound_page_days",
  {
    organizationId: org(),
    pageId: uuid("page_id").notNull().references(() => outboundPages.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.day] })],
);

/**
 * The same visits by where people came from and whether they were on a phone, and how many started the form. Only
 * counts, never a row for a person.
 */
export const outboundPageSources = pgTable(
  "outbound_page_sources",
  {
    organizationId: org(),
    pageId: uuid("page_id").notNull().references(() => outboundPages.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    source: text("source").notNull(),
    phone: boolean("phone").notNull(),
    views: integer("views").notNull().default(0),
    starts: integer("starts").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.day, t.source, t.phone] })],
);

/** One filled-in form. */
export const outboundSubmissions = pgTable(
  "outbound_submissions",
  {
    id: id(),
    organizationId: org(),
    pageId: uuid("page_id").notNull().references(() => outboundPages.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "cascade" }),
    answers: jsonb("answers").$type<{ label: string; answer: string; files?: { id: string; name: string }[] }[]>().notNull(),
    /** Which ad or link brought them: utm_source and friends. */
    from: jsonb("came_from").$type<{ source?: string; medium?: string; campaign?: string }>().notNull().default({}),
    /** Where they came from in the same words as the visits, so the two can be put side by side. */
    via: text("via"),
    phone: boolean("phone"),
    isNew: boolean("is_new").notNull().default(true),
    /** Which version they saw, while two were being compared. */
    testId: uuid("test_id").references(() => outboundPageTests.id, { onDelete: "set null" }),
    side: text("side"),
    /** What their answers added up to. Empty when no answer on the form gives points. */
    points: integer("points"),
    /** The result a quiz ended with, in the words it had that day. */
    result: text("result"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("outbound_submissions_page_idx").on(t.pageId, t.createdAt), index("outbound_submissions_prospect_idx").on(t.prospectId), index("outbound_submissions_test_idx").on(t.testId)],
);

/** Pictures on pages, kept small enough to live in the database like logos do. */
export const outboundImages = pgTable(
  "outbound_images",
  {
    id: id(),
    organizationId: org(),
    type: text("type").notNull(),
    data: text("data").notNull(),
    /** For finding it again. Nobody outside the team sees this. */
    name: text("name").notNull().default(""),
    /** What it shows, filled in wherever it's used next. */
    alt: text("alt").notNull().default(""),
    /** A small copy for lists. Pictures from before there was a library don't have one. */
    small: text("small"),
    /** A JPEG for emails, made the first time it's put in one, because Outlook can't show WebP. Never changes after that. */
    mail: text("mail"),
    mailWidth: integer("mail_width"),
    mailHeight: integer("mail_height"),
    /** So the same picture isn't kept twice. */
    hash: text("hash"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("outbound_images_org_idx").on(t.organizationId, t.createdAt), index("outbound_images_hash_idx").on(t.organizationId, t.hash)],
);

/** The agency's own web address for what visitors see: landing pages, booking pages, the shop, the blog and courses. */
export const outboundSites = pgTable(
  "outbound_sites",
  {
    id: id(),
    organizationId: org(),
    /** Only the name, like go.example.com. Unique across every business. */
    host: text("host").notNull(),
    /** What the address itself opens: nothing | page | shop | blog. */
    home: text("home").notNull().default("nothing"),
    homePageId: uuid("home_page_id").references(() => outboundPages.id, { onDelete: "set null" }),
    /** When it last proved to lead here. */
    verifiedAt: tstz("verified_at"),
    /** What went wrong at the last check. While there's something here, links use Squall's address. */
    problem: text("problem"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_sites_org_uq").on(t.organizationId), uniqueIndex("outbound_sites_host_uq").on(t.host)],
);

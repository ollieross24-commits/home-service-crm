// Landing pages and forms for the outbound agency, what people sent in, and the pictures on them.
import { boolean, date, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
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

/** One filled-in form. */
export const outboundSubmissions = pgTable(
  "outbound_submissions",
  {
    id: id(),
    organizationId: org(),
    pageId: uuid("page_id").notNull().references(() => outboundPages.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "cascade" }),
    answers: jsonb("answers").$type<{ label: string; answer: string }[]>().notNull(),
    /** Which ad or link brought them: utm_source and friends. */
    from: jsonb("came_from").$type<{ source?: string; medium?: string; campaign?: string }>().notNull().default({}),
    isNew: boolean("is_new").notNull().default(true),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("outbound_submissions_page_idx").on(t.pageId, t.createdAt), index("outbound_submissions_prospect_idx").on(t.prospectId)],
);

/** Pictures on pages, kept small enough to live in the database like logos do. */
export const outboundImages = pgTable(
  "outbound_images",
  {
    id: id(),
    organizationId: org(),
    type: text("type").notNull(),
    data: text("data").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("outbound_images_org_idx").on(t.organizationId)],
);

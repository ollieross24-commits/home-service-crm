import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import type { ProspectRule } from "@/lib/outbound-filters";
import type { HomeLayout } from "@/lib/outbound-home";

/**
 * Outbound calling for an agency that sells by cold call. These tables are separate from leads and customers on
 * purpose: nothing that reacts to a new lead (auto-replies, map pins) should ever touch a cold prospect.
 */

/** A call list: one niche or batch of prospects, optionally with its own script. */
export const outboundLists = pgTable(
  "outbound_lists",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    niche: text("niche"),
    scriptId: uuid("script_id"),
    archived: boolean("archived").notNull().default(false),
    ...timestamps(),
  },
  (t) => [index("outbound_lists_org_idx").on(t.organizationId, t.archived)],
);

/** A contact list somebody brought in: what its columns mean, and how it went. The rows arrive in batches. */
export const outboundImports = pgTable(
  "outbound_imports",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    /** The file's name. */
    name: text("name").notNull(),
    /** Where each column goes, in order (src/lib/prospect-import.ts). "" leaves it out. */
    columns: jsonb("columns").$type<string[]>().notNull(),
    listId: uuid("list_id").references(() => outboundLists.id, { onDelete: "set null" }),
    tags: text("tags").array().notNull().default([]),
    /** Fill in what's missing on prospects already on file, instead of leaving them alone. */
    fill: boolean("fill").notNull().default(false),
    /** Rows with the same business name are people at one prospect. */
    together: boolean("together").notNull().default(false),
    counts: jsonb("counts").$type<Record<string, number>>().notNull().default({}),
    /** When the last rows came in. Undoing leaves whatever happened after. */
    rowsAt: tstz("rows_at").notNull().defaultNow(),
    undoneAt: tstz("undone_at"),
    ...timestamps(),
  },
  (t) => [index("outbound_imports_org_idx").on(t.organizationId, t.createdAt)],
);

export const outboundProspects = pgTable(
  "outbound_prospects",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    listId: uuid("list_id").references(() => outboundLists.id, { onDelete: "set null" }),
    company: text("company").notNull(),
    contactName: text("contact_name"),
    title: text("title"),
    /** Digits only, with country code for North America, so duplicates are caught however it was typed. */
    phone: text("phone"),
    email: text("email"),
    website: text("website"),
    city: text("city"),
    region: text("region"),
    /** IANA zone, so the dialer can show their local time and keep calls inside business hours. */
    timezone: text("timezone"),
    niche: text("niche"),
    source: text("source"),
    tags: text("tags").array().notNull().default([]),
    /**
     * new | contacted | meeting | proposal | won | lost. Where the relationship stands, which is what the dialer
     * goes by. It follows the prospect's main deal; the deal itself (value, pipeline, stage) is in outbound_deals.
     */
    stage: text("stage").notNull().default("new"),
    /** Values for the business's own fields (outbound_fields), by key. */
    custom: jsonb("custom").$type<Record<string, unknown>>().notNull().default({}),
    /** Points from things they did (answered, clicked, booked). Workflows and people can change it. */
    score: integer("score").notNull().default(0),
    /** Do not email / do not text. Separate from dnc, which is about calls. */
    dndEmail: boolean("dnd_email").notNull().default(false),
    dndSms: boolean("dnd_sms").notNull().default(false),
    /** Why this person may be sent marketing: express | customer | inquiry | published. Null = no automated messages. */
    consentBasis: text("consent_basis"),
    consentNote: text("consent_note"),
    consentAt: tstz("consent_at"),
    /** Moved to outbound_deals. Kept so older data is never lost; nothing reads these any more. */
    setupFeeCents: integer("setup_fee_cents").notNull().default(0),
    monthlyCents: integer("monthly_cents").notNull().default(0),
    lostReason: text("lost_reason"),
    notes: text("notes"),
    attempts: integer("attempts").notNull().default(0),
    lastCalledAt: tstz("last_called_at"),
    lastOutcome: text("last_outcome"),
    /** When the dialer should offer them next (a callback, or the next try after no answer). */
    nextCallAt: tstz("next_call_at"),
    /** Do not call: the dialer never offers them and the call button is replaced by a warning. */
    dnc: boolean("dnc").notNull().default(false),
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "set null" }),
    /** Since when they've been waiting for an answer: the first thing they wrote that nobody has answered. */
    waitingSince: tstz("waiting_since"),
    /** The contact list they came in with, so an import can be undone. */
    importId: uuid("import_id").references(() => outboundImports.id, { onDelete: "set null" }),
    /** Goes up when the link to their client page is replaced, which ends the old one. */
    portalKey: integer("portal_key").notNull().default(1),
    portalOff: boolean("portal_off").notNull().default(false),
    /**
     * "email" or "phone" when a visitor typed it in on a public page, filling a gap on this record, and nobody on the
     * team has said it's theirs. Kept by the database (0128). No link to their client page goes there until then.
     */
    unchecked: text("unchecked").array().notNull().default([]),
    ...timestamps(),
  },
  (t) => [
    index("outbound_prospects_import_idx").on(t.importId),
    index("outbound_prospects_waiting_idx").on(t.organizationId, t.waitingSince).where(sql`${t.waitingSince} is not null`),
    index("outbound_prospects_org_stage_idx").on(t.organizationId, t.stage),
    index("outbound_prospects_next_idx").on(t.organizationId, t.nextCallAt),
    index("outbound_prospects_phone_idx").on(t.organizationId, t.phone),
    index("outbound_prospects_list_idx").on(t.listId),
  ],
);

/** What each person on the team is aiming for. Zero means no goal for that number. */
export const outboundGoals = pgTable(
  "outbound_goals",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    /** Per week, starting on Monday. */
    dials: integer("dials").notNull().default(0),
    meetings: integer("meetings").notNull().default(0),
    /** Recurring revenue won per calendar month. */
    monthlyCents: integer("monthly_cents").notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_goals_user_idx").on(t.organizationId, t.userId)],
);

/** How one person arranged their Outbound home. No row means the usual way. */
export const outboundHomes = pgTable(
  "outbound_homes",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    layout: jsonb("layout").$type<HomeLayout>().notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_homes_user_idx").on(t.organizationId, t.userId)],
);

/** Other people at a prospect. The main contact is on the prospect itself; each of these has their own say about emails and texts. */
export const outboundPeople = pgTable(
  "outbound_people",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title"),
    /** Digits only, like on the prospect. */
    phone: text("phone"),
    email: text("email"),
    dnc: boolean("dnc").notNull().default(false),
    dndEmail: boolean("dnd_email").notNull().default(false),
    dndSms: boolean("dnd_sms").notNull().default(false),
    consentBasis: text("consent_basis"),
    consentNote: text("consent_note"),
    consentAt: tstz("consent_at"),
    ...timestamps(),
  },
  (t) => [index("outbound_people_prospect_idx").on(t.prospectId, t.createdAt), index("outbound_people_phone_idx").on(t.organizationId, t.phone)],
);

/** Something a client is asked to send: their logo, photos, a signed form. It's on their client page until a file comes in for it. */
export const outboundFileRequests = pgTable(
  "outbound_file_requests",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    what: text("what").notNull(),
    /** When the first file for it came in. */
    doneAt: tstz("done_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_file_requests_prospect_idx").on(t.prospectId, t.createdAt)],
);

/** A business's own fields on a prospect ("Trucks on the road", "Uses ServiceTitan"). */
export const outboundFields = pgTable(
  "outbound_fields",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    /** text | number | date | select | checkbox */
    type: text("type").notNull().default("text"),
    options: text("options").array().notNull().default([]),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_fields_key_uq").on(t.organizationId, t.key)],
);

/** A saved filter ("Ontario roofers, two tries, no meeting"). Always shows whoever matches right now. */
export const outboundViews = pgTable(
  "outbound_views",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    rules: jsonb("rules").$type<ProspectRule[]>().notNull().default([]),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_views_org_idx").on(t.organizationId, t.sortOrder)],
);

export const outboundNotes = pgTable(
  "outbound_notes",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_notes_prospect_idx").on(t.prospectId, t.createdAt)],
);

/** What happened to a prospect besides calls and notes: stage moves, tags, forms, bookings, opens, clicks. */
export const outboundActivity = pgTable(
  "outbound_activity",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    detail: text("detail"),
    link: text("link"),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_activity_prospect_idx").on(t.prospectId, t.createdAt), index("outbound_activity_org_idx").on(t.organizationId, t.kind, t.createdAt)],
);

export const outboundPipelines = pgTable(
  "outbound_pipelines",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    ...timestamps(),
  },
  (t) => [index("outbound_pipelines_org_idx").on(t.organizationId, t.sortOrder)],
);

export const outboundStages = pgTable(
  "outbound_stages",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    pipelineId: uuid("pipeline_id").notNull().references(() => outboundPipelines.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#64748b"),
    /** Chance (0-100) a deal in this stage is won. Used by the forecast. */
    probability: integer("probability").notNull().default(20),
    /** contacted | meeting | proposal: what this stage means for the prospect and the dialer. */
    role: text("role").notNull().default("contacted"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [index("outbound_stages_pipeline_idx").on(t.pipelineId, t.sortOrder)],
);

/** One thing you might sell to a prospect. A prospect can have several (the first retainer, then an add-on). */
export const outboundDeals = pgTable(
  "outbound_deals",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    pipelineId: uuid("pipeline_id").notNull().references(() => outboundPipelines.id, { onDelete: "restrict" }),
    stageId: uuid("stage_id").notNull().references(() => outboundStages.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    /** open | won | lost */
    status: text("status").notNull().default("open"),
    setupFeeCents: integer("setup_fee_cents").notNull().default(0),
    monthlyCents: integer("monthly_cents").notNull().default(0),
    expectedClose: date("expected_close"),
    lostReason: text("lost_reason"),
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "set null" }),
    /** When it last changed stage, for "sitting here 12 days". */
    stageChangedAt: tstz("stage_changed_at").notNull().defaultNow(),
    closedAt: tstz("closed_at"),
    ...timestamps(),
  },
  (t) => [
    index("outbound_deals_board_idx").on(t.organizationId, t.pipelineId, t.status),
    index("outbound_deals_prospect_idx").on(t.prospectId),
    index("outbound_deals_stage_idx").on(t.stageId),
  ],
);

/** One dial. The outcome decides where the prospect goes next. */
export const outboundCalls = pgTable(
  "outbound_calls",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    /** no_answer | voicemail | gatekeeper | not_interested | callback | meeting | wrong_number | dnc */
    outcome: text("outcome").notNull(),
    note: text("note"),
    callbackAt: tstz("callback_at"),
    /** The hour of day (0-23) in the prospect's own time, for "best hour to call". */
    localHour: integer("local_hour"),
    ...timestamps(),
  },
  (t) => [index("outbound_calls_org_idx").on(t.organizationId, t.createdAt), index("outbound_calls_prospect_idx").on(t.prospectId, t.createdAt)],
);

/** What the caller reads: openers, voicemails and one card per objection. */
export const outboundScripts = pgTable(
  "outbound_scripts",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** opener | voicemail | objection | email | text. For an email the title is the subject line. */
    kind: text("kind").notNull().default("opener"),
    /** For an objection this is what the prospect says ("We already have someone"). */
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [index("outbound_scripts_org_idx").on(t.organizationId, t.kind)],
);

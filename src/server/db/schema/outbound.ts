import { boolean, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";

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
    /** new | contacted | meeting | proposal | won | lost */
    stage: text("stage").notNull().default("new"),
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
    ...timestamps(),
  },
  (t) => [
    index("outbound_prospects_org_stage_idx").on(t.organizationId, t.stage),
    index("outbound_prospects_next_idx").on(t.organizationId, t.nextCallAt),
    index("outbound_prospects_phone_idx").on(t.organizationId, t.phone),
    index("outbound_prospects_list_idx").on(t.listId),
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
    /** opener | voicemail | objection | email */
    kind: text("kind").notNull().default("opener"),
    /** For an objection this is what the prospect says ("We already have someone"). */
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [index("outbound_scripts_org_idx").on(t.organizationId, t.kind)],
);

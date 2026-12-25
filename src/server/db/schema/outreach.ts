// Texts and emails to outbound prospects: one at a time, on a timer, in bulk or from a workflow, plus trigger links.
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Batches } from "@/lib/batches";
import type { ProspectRule } from "@/lib/outbound-filters";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { outboundBookings } from "./bookings";
import { organizations } from "./core";
import { files } from "./ops";
import { outboundProspects } from "./outbound";
import { outboundWorkflowRuns } from "./workflows";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** The same email or text to many prospects. Each person gets their own row in outbound_messages. */
export const outboundCampaigns = pgTable(
  "outbound_campaigns",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    /** email | sms */
    channel: text("channel").notNull(),
    subject: text("subject"),
    /** A second subject. Half the people get this one, to see which gets opened more. */
    subjectB: text("subject_b"),
    body: text("body").notNull(),
    /** Who it was for, as chosen at the time. Null when prospects were ticked by hand. */
    rules: jsonb("rules").$type<ProspectRule[]>(),
    sendAt: tstz("send_at").notNull(),
    /** Set when it goes to some of them at a time. Each message has its own time; this is only to show it. */
    batches: jsonb("batches").$type<Batches>(),
    canceledAt: tstz("canceled_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_campaigns_org_idx").on(t.organizationId, t.createdAt)],
);

/** One text or email to one prospect. Texts are also in the inbox; this row holds the timing, the reason and the result. */
export const outboundMessages = pgTable(
  "outbound_messages",
  {
    id: id(),
    organizationId: org(),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").references(() => outboundCampaigns.id, { onDelete: "set null" }),
    /** The meeting a reminder is about. */
    bookingId: uuid("booking_id").references(() => outboundBookings.id, { onDelete: "cascade" }),
    /** The workflow run that wrote it, so stopping the run also stops the message. */
    runId: uuid("run_id").references(() => outboundWorkflowRuns.id, { onDelete: "set null" }),
    /** email | sms */
    channel: text("channel").notNull(),
    /** manual | bulk | workflow | booking | proposal. Anything but manual and booking is checked against the strict consent rules. */
    source: text("source").notNull().default("manual"),
    subject: text("subject"),
    /** a | b: which subject of a bulk email with two. Null everywhere else. */
    variant: text("variant"),
    body: text("body").notNull(),
    /** scheduled | sending | sent | failed | skipped | canceled */
    status: text("status").notNull().default("scheduled"),
    sendAt: tstz("send_at").notNull().defaultNow(),
    sentAt: tstz("sent_at"),
    error: text("error"),
    /** Addresses in the message, in order. The click page only ever sends people to one of these. */
    links: jsonb("links").$type<string[]>().notNull().default([]),
    /** Files of this prospect that go along with an email. The names stay when a file is deleted later. */
    files: jsonb("files").$type<{ id: string; name: string }[]>().notNull().default([]),
    /** Pictures in an email that went out. It keeps showing them, so deleting one says so first. */
    pictures: uuid("pictures").array().notNull().default(sql`'{}'::uuid[]`),
    openedAt: tstz("opened_at"),
    openCount: integer("open_count").notNull().default(0),
    clickedAt: tstz("clicked_at"),
    clickCount: integer("click_count").notNull().default(0),
    /** After it left: bounced | spam | later (came back this once), and why in plain words. */
    problem: text("problem"),
    problemNote: text("problem_note"),
    /** The address an email went to, and the code in its reply address. Both are set when it leaves. */
    sentTo: text("sent_to"),
    replyCode: text("reply_code"),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    index("outbound_messages_due_idx").on(t.status, t.sendAt),
    index("outbound_messages_prospect_idx").on(t.prospectId, t.createdAt),
    index("outbound_messages_campaign_idx").on(t.campaignId, t.status),
    index("outbound_messages_booking_idx").on(t.bookingId),
    index("outbound_messages_run_idx").on(t.runId),
    index("outbound_messages_org_sent_idx").on(t.organizationId, t.channel, t.sentAt),
    uniqueIndex("outbound_messages_reply_code_uq").on(t.replyCode),
  ],
);

/** What a prospect wrote back by email. It comes in by itself, or somebody types it in. */
export const outboundReplies = pgTable(
  "outbound_replies",
  {
    id: id(),
    organizationId: org(),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    /** The email they answered. Empty when somebody typed the reply in. */
    messageId: uuid("message_id").references(() => outboundMessages.id, { onDelete: "set null" }),
    /** The mail service's id for it, so one email is never taken in twice. */
    providerId: text("provider_id"),
    fromEmail: text("from_email"),
    fromName: text("from_name"),
    subject: text("subject"),
    /** Only what they wrote, as plain text, without the email they answered. */
    body: text("body").notNull(),
    /** An out of office note. It shows, but it doesn't count as an answer. */
    automatic: boolean("automatic").notNull().default(false),
    /** Somebody here answered from their own mailbox and Squall was on the copy. */
    mine: boolean("mine").notNull().default(false),
    /** The sender's own mail service says it didn't send this, so who it's from can't be trusted. */
    doubtful: boolean("doubtful").notNull().default(false),
    /** Names only. The files themselves stay in the business's own mailbox. */
    files: jsonb("files").$type<string[]>().notNull().default([]),
    /** Its Message-ID, so an answer lands in the same conversation in their mail app. */
    headerId: text("header_id"),
    /** Who typed it in. */
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("outbound_replies_provider_uq").on(t.providerId),
    index("outbound_replies_prospect_idx").on(t.prospectId, t.createdAt),
    index("outbound_replies_message_idx").on(t.messageId),
    index("outbound_replies_org_idx").on(t.organizationId, t.createdAt),
  ],
);

/** A link that remembers who tapped it ("Price list"), and can tag them. */
export const outboundLinks = pgTable(
  "outbound_links",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    /** Used in a message as {{link.price_list}}. */
    key: text("key").notNull(),
    code: text("code").notNull(),
    /** Empty when the link opens a file. */
    url: text("url").notNull(),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    /** Added to whoever taps it. */
    tag: text("tag"),
    clicks: integer("clicks").notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_links_key_uq").on(t.organizationId, t.key), uniqueIndex("outbound_links_code_uq").on(t.code)],
);

/** Something written once and used in many places: this month's offer, opening hours, an address. */
export const outboundSaved = pgTable(
  "outbound_saved",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    /** Used as {{saved.this_months_offer}}. Never changes, so words that use it keep working after a new name. */
    key: text("key").notNull(),
    value: text("value").notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_saved_key_uq").on(t.organizationId, t.key)],
);

/** Who gets the outbound report by email, and when the next one goes. Each person switches it on for themselves. */
export const outboundReportMail = pgTable(
  "outbound_report_mail",
  {
    id: id(),
    organizationId: org(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** week | month */
    every: text("every").$type<"week" | "month">().notNull(),
    nextAt: tstz("next_at").notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_report_mail_uq").on(t.organizationId, t.userId), index("outbound_report_mail_due_idx").on(t.nextAt)],
);

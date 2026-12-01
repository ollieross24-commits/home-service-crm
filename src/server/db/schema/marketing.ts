import { index, integer, jsonb, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { customers } from "./crm";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export type Segment = {
  tags?: string[];
  city?: string | null;
  /** Last completed job at least this many days ago (win-back). */
  lastServiceOlderThanDays?: number | null;
  /** Last completed job within this many days. */
  lastServiceWithinDays?: number | null;
  hasActivePlan?: "yes" | "no" | null;
  minLifetimeCents?: number | null;
};

export const campaignStatus = pgEnum("campaign_status", ["draft", "scheduled", "sending", "sent", "cancelled"]);

export const campaigns = pgTable(
  "campaigns",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    channel: text("channel").notNull(), // sms | email
    status: campaignStatus("status").notNull().default("draft"),
    segment: jsonb("segment").$type<Segment>().notNull().default({}),
    smsBody: text("sms_body"),
    emailSubject: text("email_subject"),
    emailBody: text("email_body"),
    scheduledAt: tstz("scheduled_at"),
    startedAt: tstz("started_at"),
    finishedAt: tstz("finished_at"),
    recipientCount: integer("recipient_count").notNull().default(0),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("campaigns_org_idx").on(t.organizationId, t.createdAt)],
);

export const recipientStatus = pgEnum("campaign_recipient_status", ["queued", "sent", "failed", "not_sent", "skipped"]);

export const campaignRecipients = pgTable(
  "campaign_recipients",
  {
    id: id(),
    organizationId: org(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    address: text("address").notNull(), // phone or email it went to
    /** Why sending is allowed under CASL: "express" (opted in) or "implied" (customer within 2 years). */
    consentBasis: text("consent_basis").notNull(),
    status: recipientStatus("status").notNull().default("queued"),
    detail: text("detail"),
    sentAt: tstz("sent_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("campaign_recipients_uq").on(t.campaignId, t.customerId), index("campaign_recipients_status_idx").on(t.campaignId, t.status)],
);

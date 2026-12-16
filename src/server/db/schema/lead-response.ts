import { index, uniqueIndex, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";

/**
 * Texts that go out a little after something happened: the "we got your form" text after a lead comes in, and
 * the missed-call text. A row waits here until its due time, then a worker sends it (or records why not).
 */
export const leadResponseJobs = pgTable(
  "lead_response_jobs",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** speed_to_lead | missed_call */
    kind: text("kind").notNull(),
    /** One job per lead, or per phone call. */
    dedupeKey: text("dedupe_key").notNull(),
    dueAt: tstz("due_at").notNull(),
    /** pending | sent | skipped | failed */
    status: text("status").notNull().default("pending"),
    detail: text("detail"),
    executedAt: tstz("executed_at"),
    /** Lead: { leadId }. Missed call: { from, to, callId, transcript?, summary?, voicemail? }. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps(),
  },
  (t) => [uniqueIndex("lead_response_dedupe_uq").on(t.organizationId, t.kind, t.dedupeKey), index("lead_response_due_idx").on(t.status, t.dueAt), index("lead_response_org_idx").on(t.organizationId, t.kind, t.createdAt)],
);

import { boolean, index, integer, jsonb, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Flow } from "@/lib/automation-flow";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/**
 * A rule: when <trigger> happens (or relative to a date), after <delay>, do <action> with a message template.
 * Triggers and actions come from a fixed catalog (src/server/automations/catalog.ts) so each one is well tested.
 */
export const automations = pgTable(
  "automations",
  {
    id: id(),
    organizationId: org(),
    /** Catalog recipe key, e.g. "review_request". One automation per recipe per business. */
    recipe: text("recipe").notNull(),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    /** Minutes after the trigger (positive) or before the date (negative, for reminders). */
    offsetMinutes: integer("offset_minutes").notNull().default(0),
    channel: text("channel").notNull().default("sms"), // sms | email | sms_then_email
    smsTemplate: text("sms_template"),
    emailSubject: text("email_subject"),
    emailTemplate: text("email_template"),
    /** Who it's for: certain trades only (none = all) and a service-plan filter. Null means everyone. See lib/automation-audience. */
    audience: jsonb("audience").$type<{ trades: string[]; plan: "any" | "plan" | "one_time" }>(),
    /** The version new runs use. Older runs finish on the version they started on. */
    activeVersionId: uuid("active_version_id"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("automations_org_recipe_uq").on(t.organizationId, t.recipe)],
);

export const automationRunStatus = pgEnum("automation_run_status", ["scheduled", "sent", "skipped", "failed", "cancelled"]);

/** One planned execution. The unique key makes scheduling idempotent (e.g. one reminder per job per start time). */
export const automationRuns = pgTable(
  "automation_runs",
  {
    id: id(),
    organizationId: org(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    dueAt: tstz("due_at").notNull(),
    status: automationRunStatus("status").notNull().default("scheduled"),
    channel: text("channel"),
    detail: text("detail"),
    attempts: integer("attempts").notNull().default(0),
    executedAt: tstz("executed_at"),
    /** Which version and step this run carries out. A null step means "the first step". */
    versionId: uuid("version_id"),
    stepId: text("step_id"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("automation_runs_dedupe_uq").on(t.automationId, t.dedupeKey), index("automation_runs_due_idx").on(t.status, t.dueAt)],
);

/** A version of an automation: the steps drawn in the builder. One is live at a time. */
export const automationVersions = pgTable(
  "automation_versions",
  {
    id: id(),
    organizationId: org(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    flow: jsonb("flow").$type<Flow>().notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("automation_versions_name_uq").on(t.automationId, t.name)],
);

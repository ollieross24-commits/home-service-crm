// Workflows for outbound prospects: the steps, and where each prospect is in them.
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Step, Trigger } from "@/lib/outbound-workflows";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";
import { outboundProspects } from "./outbound";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export const outboundWorkflows = pgTable(
  "outbound_workflows",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    trigger: jsonb("trigger").$type<Trigger>().notNull(),
    steps: jsonb("steps").$type<Step[]>().notNull().default([]),
    /** Null while it's off. Nothing that happened before this moment starts it. */
    enabledAt: tstz("enabled_at"),
    /** Whether the same prospect can go through more than once. */
    again: boolean("again").notNull().default(false),
    stopOnReply: boolean("stop_on_reply").notNull().default(true),
    stopOnBooked: boolean("stop_on_booked").notNull().default(true),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_workflows_org_idx").on(t.organizationId, t.createdAt)],
);

/** When each person last got somebody from a step that shares new prospects out in turn. */
export const outboundTurns = pgTable(
  "outbound_turns",
  {
    id: id(),
    organizationId: org(),
    workflowId: uuid("workflow_id").notNull().references(() => outboundWorkflows.id, { onDelete: "cascade" }),
    stepId: text("step_id").notNull(),
    userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    lastAt: tstz("last_at").notNull(),
  },
  (t) => [uniqueIndex("outbound_turns_one_uq").on(t.workflowId, t.stepId, t.userId)],
);

/** One prospect going through one workflow. */
export const outboundWorkflowRuns = pgTable(
  "outbound_workflow_runs",
  {
    id: id(),
    organizationId: org(),
    workflowId: uuid("workflow_id").notNull().references(() => outboundWorkflows.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => outboundProspects.id, { onDelete: "cascade" }),
    /** The steps as they were when this person started, so an edit never drops someone halfway into something else. */
    steps: jsonb("steps").$type<Step[]>().notNull(),
    /** The step they're on. */
    stepId: text("step_id"),
    /** Set once a wait has begun, so arriving at it and finishing it aren't mixed up. */
    waiting: boolean("waiting").notNull().default(false),
    /** active | done | stopped | failed */
    status: text("status").notNull().default("active"),
    dueAt: tstz("due_at").notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    /** Why it stopped. */
    detail: text("detail"),
    log: jsonb("log").$type<{ at: string; text: string }[]>().notNull().default([]),
    /** The event that started it, so the same event can't start it twice. */
    eventId: uuid("event_id"),
    startedBy: uuid("started_by").references(() => user.id, { onDelete: "set null" }),
    endedAt: tstz("ended_at"),
    ...timestamps(),
  },
  (t) => [
    index("outbound_workflow_runs_due_idx").on(t.status, t.dueAt),
    index("outbound_workflow_runs_prospect_idx").on(t.prospectId, t.createdAt),
    index("outbound_workflow_runs_workflow_idx").on(t.workflowId, t.createdAt),
    uniqueIndex("outbound_workflow_runs_event_uq").on(t.workflowId, t.eventId),
    uniqueIndex("outbound_workflow_runs_one_uq").on(t.workflowId, t.prospectId).where(sql`status = 'active'`),
  ],
);

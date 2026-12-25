// Selling Squall to clients: the agency's own plans, account templates, and which client is on which plan.
import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { TemplateData } from "@/lib/client-templates";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { organizations } from "./core";
import { outboundProspects } from "./outbound";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** A copy of how one business is set up (price list, stages, forms, automations), never its customers or money. */
export const clientTemplates = pgTable("client_templates", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  description: text("description"),
  /** The business it was copied from, so it can be refreshed. */
  sourceOrgId: uuid("source_org_id").references(() => organizations.id, { onDelete: "set null" }),
  data: jsonb("data").$type<TemplateData>().notNull(),
  createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
  ...timestamps(),
});

export const clientPlans = pgTable(
  "client_plans",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    blurb: text("blurb"),
    /** Per month, in CAD. */
    priceCents: integer("price_cents").notNull(),
    /** Charged once with the first payment. */
    setupCents: integer("setup_cents").notNull().default(0),
    trialDays: integer("trial_days").notNull().default(14),
    /** Null: any team size. */
    maxPeople: integer("max_people"),
    includes: text("includes").array().notNull().default([]),
    templateId: uuid("template_id").references(() => clientTemplates.id, { onDelete: "set null" }),
    /** The public sign-up page: /join/{slug}. Only works while selfServe is on. */
    slug: text("slug").notNull(),
    selfServe: boolean("self_serve").notNull().default(false),
    archivedAt: tstz("archived_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("client_plans_slug_uq").on(t.slug), index("client_plans_org_idx").on(t.organizationId)],
);

/**
 * One client business. Its price is copied from the plan when it joins, so changing a plan never changes what an
 * existing client pays.
 */
export const clientAccounts = pgTable(
  "client_accounts",
  {
    id: id(),
    organizationId: org(),
    clientOrgId: uuid("client_org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    planId: uuid("plan_id").references(() => clientPlans.id, { onDelete: "set null" }),
    planName: text("plan_name").notNull(),
    priceCents: integer("price_cents").notNull(),
    setupCents: integer("setup_cents").notNull().default(0),
    /** When their subscription first went through, so the setup fee is never charged twice. */
    setupPaidAt: tstz("setup_paid_at"),
    trialDays: integer("trial_days").notNull().default(0),
    maxPeople: integer("max_people"),
    includes: text("includes").array().notNull().default([]),
    /** The client's owner signed in. The free trial counts from here. */
    startedAt: tstz("started_at"),
    ownerName: text("owner_name"),
    ownerEmail: text("owner_email"),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("client_accounts_client_uq").on(t.clientOrgId), index("client_accounts_org_idx").on(t.organizationId)],
);

import { bigint, boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { addresses, customers, services } from "./crm";
import { crews, jobs, signatures } from "./ops";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const money = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);

export const agreementTemplates = pgTable("agreement_templates", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  /** Markdown-ish text with {{merge_fields}}. Editing creates a new version; signed agreements keep their rendered copy. */
  body: text("body").notNull(),
  version: integer("version").notNull().default(1),
  isDefault: boolean("is_default").notNull().default(false),
  active: boolean("active").notNull().default(true),
  /** Ready-made agreement this was seeded as (quarterly, triannual, biannual, employee kinds). Picks the right one for a plan. */
  kind: text("kind"),
  ...timestamps(),
});

export const planFrequency = pgEnum("plan_frequency", ["monthly", "biweekly", "quarterly", "three_per_year", "twice_per_year", "annually", "custom"]);
export const planStatus = pgEnum("plan_status", ["draft", "pending_signature", "active", "cancelled", "expired", "renewed"]);
export const planBilling = pgEnum("plan_billing", ["per_visit", "upfront"]);
export const intervalUnit = pgEnum("interval_unit", ["days", "weeks", "months"]);

export const servicePlans = pgTable(
  "service_plans",
  {
    id: id(),
    organizationId: org(),
    number: integer("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    addressId: uuid("address_id").references(() => addresses.id),
    name: text("name").notNull(),
    status: planStatus("status").notNull().default("draft"),
    frequency: planFrequency("frequency").notNull(),
    customEvery: integer("custom_every"),
    customUnit: intervalUnit("custom_unit"),
    startDate: date("start_date").notNull(),
    termMonths: integer("term_months").notNull().default(12),
    endDate: date("end_date").notNull(),
    /** Pre-tax price per visit after the plan discount. */
    perVisitSubtotalCents: money("per_visit_subtotal_cents"),
    perVisitTaxCents: money("per_visit_tax_cents"),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    /** "percent" uses discountPercent, "amount" takes discountAmountCents off every visit. */
    discountType: text("discount_type").$type<"percent" | "amount">().notNull().default("percent"),
    discountAmountCents: money("discount_amount_cents"),
    /** Pre-tax price for single visits that differ from the standard one, keyed by visit number: {"1": 9900}. Kept here, not on the visit rows, because editing a plan rebuilds the visits. */
    visitPrices: jsonb("visit_prices").$type<Record<string, number>>().notNull().default({}),
    /** Agreement clauses switched on or off for this plan, keyed by option (insured, tracks, ...). Missing keys use the default. */
    agreementOptions: jsonb("agreement_options").$type<Record<string, boolean>>().notNull().default({}),
    visitsPerTerm: integer("visits_per_term").notNull().default(0),
    /** Pre-tax value of the whole term. */
    contractValueCents: money("contract_value_cents"),
    visitDurationMinutes: integer("visit_duration_minutes").notNull().default(120),
    billing: planBilling("billing").notNull().default("per_visit"),
    autoRenew: boolean("auto_renew").notNull().default(true),
    renewalNoticeDays: integer("renewal_notice_days").notNull().default(30),
    renewalReminderSentAt: tstz("renewal_reminder_sent_at"),
    preferredCrewId: uuid("preferred_crew_id").references(() => crews.id, { onDelete: "set null" }),
    notes: text("notes"),
    publicToken: text("public_token").notNull().unique(),
    sentAt: tstz("sent_at"),
    signedAt: tstz("signed_at"),
    activatedAt: tstz("activated_at"),
    cancelledAt: tstz("cancelled_at"),
    cancelReason: text("cancel_reason"),
    renewedFromId: uuid("renewed_from_id"),
    renewedToId: uuid("renewed_to_id"),
    salespersonId: uuid("salesperson_id").references(() => user.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex("service_plans_org_number_uq").on(t.organizationId, t.number),
    uniqueIndex("service_plans_renewed_from_uq").on(t.renewedFromId),
    index("service_plans_org_status_idx").on(t.organizationId, t.status),
    index("service_plans_customer_idx").on(t.organizationId, t.customerId),
    index("service_plans_end_idx").on(t.organizationId, t.endDate),
  ],
);

export const servicePlanItems = pgTable(
  "service_plan_items",
  {
    id: id(),
    organizationId: org(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => servicePlans.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    quantity: numeric("quantity", { precision: 12, scale: 2, mode: "number" }).notNull().default(1),
    unitPriceCents: bigint("unit_price_cents", { mode: "number" }).notNull(),
    taxRateBps: integer("tax_rate_bps"),
    durationMinutes: integer("duration_minutes"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("service_plan_items_plan_idx").on(t.planId)],
);

export const visitStatus = pgEnum("visit_status", ["upcoming", "job_created", "completed", "skipped", "cancelled"]);

/** One row per planned visit. (plan, visit_number) is unique, and each visit links to at most one job, so generation can never duplicate. */
export const servicePlanVisits = pgTable(
  "service_plan_visits",
  {
    id: id(),
    organizationId: org(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => servicePlans.id, { onDelete: "cascade" }),
    visitNumber: integer("visit_number").notNull(),
    dueOn: date("due_on").notNull(),
    status: visitStatus("status").notNull().default("upcoming"),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    completedAt: tstz("completed_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("service_plan_visits_plan_number_uq").on(t.planId, t.visitNumber),
    uniqueIndex("service_plan_visits_job_uq").on(t.jobId),
    index("service_plan_visits_due_idx").on(t.organizationId, t.status, t.dueOn),
  ],
);

export const agreementStatus = pgEnum("agreement_status", ["pending", "signed", "void"]);

export const agreements = pgTable(
  "agreements",
  {
    id: id(),
    organizationId: org(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => servicePlans.id, { onDelete: "cascade" }),
    templateId: uuid("template_id").references(() => agreementTemplates.id, { onDelete: "set null" }),
    templateVersion: integer("template_version"),
    /** The exact text the customer sees and signs. Never regenerated after creation. */
    renderedBody: text("rendered_body").notNull(),
    bodyHash: text("body_hash").notNull(),
    status: agreementStatus("status").notNull().default("pending"),
    signatureId: uuid("signature_id").references(() => signatures.id),
    signedOffline: boolean("signed_offline").notNull().default(false),
    signedAt: tstz("signed_at"),
    ...timestamps(),
  },
  (t) => [index("agreements_plan_idx").on(t.planId)],
);

export type PlanTemplateItem = { serviceId: string | null; name: string; description: string | null; quantity: number; unitPriceCents: number; taxRateBps: number | null; durationMinutes: number | null };

/**
 * A ready-made plan ("Biannual windows", "Tri-annual full exterior"). Starting a plan from one fills in the cadence,
 * services, price, term and agreement; only the customer and start date are left to pick.
 */
export const planTemplates = pgTable("plan_templates", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  description: text("description"),
  frequency: planFrequency("frequency").notNull(),
  customEvery: integer("custom_every"),
  customUnit: intervalUnit("custom_unit"),
  termMonths: integer("term_months").notNull().default(12),
  items: jsonb("items").$type<PlanTemplateItem[]>().notNull().default([]),
  discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
  billing: planBilling("billing").notNull().default("per_visit"),
  autoRenew: boolean("auto_renew").notNull().default(true),
  renewalNoticeDays: integer("renewal_notice_days").notNull().default(30),
  notes: text("notes"),
  agreementTemplateId: uuid("agreement_template_id").references(() => agreementTemplates.id, { onDelete: "set null" }),
  archivedAt: tstz("archived_at"),
  ...timestamps(),
});

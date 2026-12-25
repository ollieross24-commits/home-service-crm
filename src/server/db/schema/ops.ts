import { boolean, index, integer, jsonb, numeric, pgEnum, pgTable, text, uniqueIndex, uuid, bigint, date, customType } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { id, softDelete, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { addresses, customers, leads, services } from "./crm";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** Postgres tstzrange as "[start,end)" string. */
export const tstzrange = customType<{ data: string; driverData: string }>({
  dataType: () => "tstzrange",
});

// ---------------- Files (photos, receipts, documents) ----------------

export const files = pgTable(
  "files",
  {
    id: id(),
    organizationId: org(),
    storageKey: text("storage_key").notNull().unique(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    kind: text("kind").notNull().default("document"),
    caption: text("caption"),
    uploadedBy: uuid("uploaded_by").references(() => user.id, { onDelete: "set null" }),
    /** Since when a prospect's file is on their client page. */
    sharedAt: tstz("shared_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    ...softDelete(),
  },
  (t) => [index("files_entity_idx").on(t.organizationId, t.entityType, t.entityId)],
);

// ---------------- Signatures ----------------

export const signatures = pgTable(
  "signatures",
  {
    id: id(),
    organizationId: org(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    signerName: text("signer_name").notNull(),
    signerEmail: text("signer_email"),
    /** PNG data URL of the drawn signature (small) */
    imageData: text("image_data"),
    /** SHA-256 of the document content the signer agreed to */
    documentHash: text("document_hash").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    signedAt: tstz("signed_at").notNull().defaultNow(),
  },
  (t) => [index("signatures_entity_idx").on(t.organizationId, t.entityType, t.entityId)],
);

// ---------------- Estimates ----------------

export const estimateStatus = pgEnum("estimate_status", ["draft", "sent", "viewed", "accepted", "declined", "expired", "converted"]);
export const discountType = pgEnum("discount_type", ["none", "amount", "percent"]);

export const estimates = pgTable(
  "estimates",
  {
    id: id(),
    organizationId: org(),
    number: integer("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    addressId: uuid("address_id").references(() => addresses.id),
    status: estimateStatus("status").notNull().default("draft"),
    title: text("title"),
    message: text("message"),
    terms: text("terms"),
    validUntil: date("valid_until"),
    discountType: discountType("discount_type").notNull().default("none"),
    /** cents for "amount", basis points for "percent" */
    discountValue: bigint("discount_value", { mode: "number" }).notNull().default(0),
    subtotalCents: bigint("subtotal_cents", { mode: "number" }).notNull().default(0),
    discountCents: bigint("discount_cents", { mode: "number" }).notNull().default(0),
    taxCents: bigint("tax_cents", { mode: "number" }).notNull().default(0),
    totalCents: bigint("total_cents", { mode: "number" }).notNull().default(0),
    allowSelfBooking: boolean("allow_self_booking").notNull().default(true),
    minNoticeHours: integer("min_notice_hours"),
    estimatedDurationMinutes: integer("estimated_duration_minutes"),
    publicToken: text("public_token").notNull().unique(),
    salespersonId: uuid("salesperson_id").references(() => user.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    sentAt: tstz("sent_at"),
    viewedAt: tstz("viewed_at"),
    acceptedAt: tstz("accepted_at"),
    declinedAt: tstz("declined_at"),
    declineReason: text("decline_reason"),
    signatureId: uuid("signature_id").references(() => signatures.id),
    jobId: uuid("job_id"),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex("estimates_org_number_uq").on(t.organizationId, t.number),
    index("estimates_org_status_idx").on(t.organizationId, t.status),
    index("estimates_customer_idx").on(t.organizationId, t.customerId),
  ],
);

export const estimateItems = pgTable(
  "estimate_items",
  {
    id: id(),
    organizationId: org(),
    estimateId: uuid("estimate_id")
      .notNull()
      .references(() => estimates.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    quantity: numeric("quantity", { precision: 12, scale: 2, mode: "number" }).notNull().default(1),
    unitPriceCents: bigint("unit_price_cents", { mode: "number" }).notNull(),
    taxRateBps: integer("tax_rate_bps"),
    optional: boolean("optional").notNull().default(false),
    selected: boolean("selected").notNull().default(true),
    durationMinutes: integer("duration_minutes"),
    lineTotalCents: bigint("line_total_cents", { mode: "number" }).notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("estimate_items_estimate_idx").on(t.estimateId)],
);

// ---------------- Crews ----------------

export const crews = pgTable("crews", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#0e7490"),
  active: boolean("active").notNull().default(true),
  ...timestamps(),
});

export const crewMembers = pgTable(
  "crew_members",
  {
    id: id(),
    organizationId: org(),
    crewId: uuid("crew_id")
      .notNull()
      .references(() => crews.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    isLead: boolean("is_lead").notNull().default(false),
  },
  (t) => [uniqueIndex("crew_members_uq").on(t.crewId, t.userId)],
);

// ---------------- Jobs ----------------

export const jobStatus = pgEnum("job_status", ["unscheduled", "scheduled", "en_route", "started", "completed", "cancelled", "rescheduled"]);
export const paymentStatus = pgEnum("payment_status", ["unpaid", "partial", "paid", "refunded"]);

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    organizationId: org(),
    number: integer("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    addressId: uuid("address_id").references(() => addresses.id),
    estimateId: uuid("estimate_id").references(() => estimates.id, { onDelete: "set null" }),
    servicePlanVisitId: uuid("service_plan_visit_id"),
    title: text("title"),
    status: jobStatus("status").notNull().default("unscheduled"),
    startsAt: tstz("starts_at"),
    endsAt: tstz("ends_at"),
    crewId: uuid("crew_id").references(() => crews.id, { onDelete: "set null" }),
    salespersonId: uuid("salesperson_id").references(() => user.id, { onDelete: "set null" }),
    instructions: text("instructions"),
    internalNotes: text("internal_notes"),
    discountType: discountType("discount_type").notNull().default("none"),
    discountValue: bigint("discount_value", { mode: "number" }).notNull().default(0),
    subtotalCents: bigint("subtotal_cents", { mode: "number" }).notNull().default(0),
    discountCents: bigint("discount_cents", { mode: "number" }).notNull().default(0),
    taxCents: bigint("tax_cents", { mode: "number" }).notNull().default(0),
    totalCents: bigint("total_cents", { mode: "number" }).notNull().default(0),
    paymentStatus: paymentStatus("payment_status").notNull().default("unpaid"),
    indicators: uuid("indicators").array().notNull().default(sql`'{}'::uuid[]`),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().notNull().default({}),
    confirmationToken: text("confirmation_token").notNull().unique(),
    confirmedAt: tstz("confirmed_at"),
    /**
     * A time the customer asked for on the online estimate. The job stays unscheduled until the business confirms it, so
     * nothing goes on the calendar (or to the customer) before then. While the request is pending, requested_start to
     * requested_end holds that time against other online bookings.
     */
    onlineRequestStatus: text("online_request_status").$type<"pending" | "confirmed" | "declined">(),
    onlineRequestedAt: tstz("online_requested_at"),
    onlineResolvedAt: tstz("online_resolved_at"),
    requestedStart: tstz("requested_start"),
    requestedEnd: tstz("requested_end"),
    /** How long the customer is told the arrival could be, counted from the start: "between 10:00 and 12:00". */
    arrivalWindowMinutes: integer("arrival_window_minutes"),
    enRouteAt: tstz("en_route_at"),
    startedAt: tstz("started_at"),
    completedAt: tstz("completed_at"),
    cancelledAt: tstz("cancelled_at"),
    cancelReason: text("cancel_reason"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex("jobs_org_number_uq").on(t.organizationId, t.number),
    uniqueIndex("jobs_plan_visit_uq").on(t.servicePlanVisitId),
    index("jobs_org_starts_idx").on(t.organizationId, t.startsAt),
    index("jobs_org_status_idx").on(t.organizationId, t.status),
    index("jobs_customer_idx").on(t.organizationId, t.customerId),
    index("jobs_org_completed_idx").on(t.organizationId, t.completedAt),
    index("jobs_online_request_idx").on(t.organizationId, t.onlineRequestStatus),
  ],
);

export const jobItems = pgTable(
  "job_items",
  {
    id: id(),
    organizationId: org(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    quantity: numeric("quantity", { precision: 12, scale: 2, mode: "number" }).notNull().default(1),
    unitPriceCents: bigint("unit_price_cents", { mode: "number" }).notNull(),
    taxRateBps: integer("tax_rate_bps"),
    durationMinutes: integer("duration_minutes"),
    lineTotalCents: bigint("line_total_cents", { mode: "number" }).notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("job_items_job_idx").on(t.jobId)],
);

/**
 * One row per (job, employee). `during` mirrors the job's time; the database rejects overlapping
 * active assignments for the same employee (exclusion constraint added in SQL migration).
 */
export const jobAssignments = pgTable(
  "job_assignments",
  {
    id: id(),
    organizationId: org(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    during: tstzrange("during"),
    active: boolean("active").notNull().default(true),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("job_assignments_job_user_uq").on(t.jobId, t.userId), index("job_assignments_user_idx").on(t.organizationId, t.userId)],
);

export const jobStatusHistory = pgTable(
  "job_status_history",
  {
    id: id(),
    organizationId: org(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    fromStatus: jobStatus("from_status"),
    toStatus: jobStatus("to_status").notNull(),
    note: text("note"),
    changedBy: uuid("changed_by").references(() => user.id, { onDelete: "set null" }),
    lat: numeric("lat", { mode: "number" }),
    lng: numeric("lng", { mode: "number" }),
    at: tstz("at").notNull().defaultNow(),
  },
  (t) => [index("job_status_history_job_idx").on(t.jobId, t.at)],
);

export const checklistTemplates = pgTable("checklist_templates", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  items: jsonb("items").$type<string[]>().notNull().default([]),
  /** When set, the template is added automatically to jobs containing this service. */
  serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
  active: boolean("active").notNull().default(true),
  ...timestamps(),
});

export const jobChecklistItems = pgTable(
  "job_checklist_items",
  {
    id: id(),
    organizationId: org(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    doneAt: tstz("done_at"),
    doneBy: uuid("done_by").references(() => user.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("job_checklist_job_idx").on(t.jobId)],
);

export const jobIndicators = pgTable("job_indicators", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#f59e0b"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps(),
});

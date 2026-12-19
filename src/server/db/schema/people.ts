import { bigint, boolean, char, date, doublePrecision, index, integer, jsonb, pgEnum, pgTable, smallint, text, time, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { jobs } from "./ops";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const person = () =>
  uuid("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
const money = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);

/** Employment & payroll details for a team member. One per (organization, user). */
export const employeeProfiles = pgTable(
  "employee_profiles",
  {
    id: id(),
    organizationId: org(),
    userId: person(),
    employeeNumber: text("employee_number"),
    /** Province of employment — decides provincial tax and employment-standards rules. */
    province: char("province", { length: 2 }).notNull().default("PE"),
    hireDate: date("hire_date"),
    endDate: date("end_date"),
    /** AES-256-GCM encrypted; only last 3 digits kept in clear for display. */
    sinEncrypted: text("sin_encrypted"),
    sinLast3: text("sin_last3"),
    td1FederalClaimCents: bigint("td1_federal_claim_cents", { mode: "number" }),
    td1ProvincialClaimCents: bigint("td1_provincial_claim_cents", { mode: "number" }),
    additionalTaxCents: money("additional_tax_cents"),
    cppExempt: boolean("cpp_exempt").notNull().default(false),
    eiExempt: boolean("ei_exempt").notNull().default(false),
    /** Override of the province's minimum vacation pay, in basis points (400 = 4%). */
    vacationPayBps: integer("vacation_pay_bps"),
    /** Paid each pay period (default) or accrued and paid when vacation is taken. */
    vacationPaidEachPeriod: boolean("vacation_paid_each_period").notNull().default(true),
    birthDate: date("birth_date"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("employee_profiles_org_user_uq").on(t.organizationId, t.userId)],
);

export const payRateKind = pgEnum("pay_rate_kind", ["hourly", "per_job", "job_percent", "commission_percent", "minimum_hourly"]);

/**
 * Compensation history. Rates are never edited in place: a new row starts on its effective date
 * and the previous row is closed, so past earnings keep the rate that applied at the time.
 */
export const payRates = pgTable(
  "pay_rates",
  {
    id: id(),
    organizationId: org(),
    userId: person(),
    kind: payRateKind("kind").notNull(),
    /**
     * cents for hourly/per_job/minimum_hourly; basis points for percentages. minimum_hourly is a guaranteed
     * wage: for each pay period the person gets whichever is more, their pay or hours worked × this rate.
     */
    amount: bigint("amount", { mode: "number" }).notNull(),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("pay_rates_user_idx").on(t.organizationId, t.userId, t.kind, t.effectiveFrom)],
);

export const availability = pgTable(
  "availability",
  {
    id: id(),
    organizationId: org(),
    userId: person(),
    weekday: smallint("weekday").notNull(), // 0 = Sunday
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
  },
  (t) => [index("availability_user_idx").on(t.organizationId, t.userId)],
);

/** Specific dates someone says they can work, on top of their usual week. */
export const workDays = pgTable(
  "work_days",
  {
    id: id(),
    organizationId: org(),
    userId: person(),
    day: date("day").notNull(),
    /** Both empty means any time that day. */
    startTime: time("start_time"),
    endTime: time("end_time"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("work_days_user_day_uq").on(t.organizationId, t.userId, t.day), index("work_days_day_idx").on(t.organizationId, t.day)],
);

export const timeOffStatus = pgEnum("time_off_status", ["requested", "approved", "declined"]);

export const timeOff = pgTable(
  "time_off",
  {
    id: id(),
    organizationId: org(),
    userId: person(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    reason: text("reason"),
    status: timeOffStatus("status").notNull().default("requested"),
    decidedBy: uuid("decided_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("time_off_user_idx").on(t.organizationId, t.userId, t.startsOn)],
);

export const shifts = pgTable(
  "shifts",
  {
    id: id(),
    organizationId: org(),
    userId: person(),
    startsAt: tstz("starts_at").notNull(),
    endsAt: tstz("ends_at").notNull(),
    note: text("note"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("shifts_user_idx").on(t.organizationId, t.userId, t.startsAt)],
);

/** Time clock. At most one open entry per person (partial unique index in SQL). */
export const timeEntries = pgTable(
  "time_entries",
  {
    id: id(),
    organizationId: org(),
    userId: person(),
    clockInAt: tstz("clock_in_at").notNull(),
    clockOutAt: tstz("clock_out_at"),
    /** Total unpaid break minutes. */
    breakMinutes: integer("break_minutes").notNull().default(0),
    breakStartedAt: tstz("break_started_at"),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    inLat: doublePrecision("in_lat"),
    inLng: doublePrecision("in_lng"),
    outLat: doublePrecision("out_lat"),
    outLng: doublePrecision("out_lng"),
    source: text("source").notNull().default("app"),
    note: text("note"),
    approvedAt: tstz("approved_at"),
    approvedBy: uuid("approved_by").references(() => user.id, { onDelete: "set null" }),
    lockedByPayRunId: uuid("locked_by_pay_run_id"),
    ...timestamps(),
  },
  (t) => [index("time_entries_user_idx").on(t.organizationId, t.userId, t.clockInAt)],
);

// ---------------- Payroll ----------------

export const payRunStatus = pgEnum("pay_run_status", ["draft", "approved", "paid", "void"]);

export const payRuns = pgTable(
  "pay_runs",
  {
    id: id(),
    organizationId: org(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(), // inclusive
    payDate: date("pay_date").notNull(),
    frequency: text("frequency").notNull(),
    periodsPerYear: integer("periods_per_year").notNull(),
    status: payRunStatus("status").notNull().default("draft"),
    /** Which published rule set (e.g. "CA-2026-01", "PE-2026-01") produced the numbers. */
    ruleSets: jsonb("rule_sets").$type<string[]>().notNull().default([]),
    approvedAt: tstz("approved_at"),
    approvedBy: uuid("approved_by").references(() => user.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("pay_runs_org_period_uq").on(t.organizationId, t.periodStart, t.periodEnd), index("pay_runs_org_idx").on(t.organizationId, t.payDate)],
);

export const payStubs = pgTable(
  "pay_stubs",
  {
    id: id(),
    organizationId: org(),
    payRunId: uuid("pay_run_id")
      .notNull()
      .references(() => payRuns.id, { onDelete: "cascade" }),
    userId: person(),
    province: char("province", { length: 2 }).notNull(),
    grossCents: money("gross_cents"),
    vacationPayCents: money("vacation_pay_cents"),
    taxableCents: money("taxable_cents"),
    cppCents: money("cpp_cents"),
    cpp2Cents: money("cpp2_cents"),
    eiCents: money("ei_cents"),
    federalTaxCents: money("federal_tax_cents"),
    provincialTaxCents: money("provincial_tax_cents"),
    otherDeductionsCents: money("other_deductions_cents"),
    netCents: money("net_cents"),
    employerCppCents: money("employer_cpp_cents"),
    employerCpp2Cents: money("employer_cpp2_cents"),
    employerEiCents: money("employer_ei_cents"),
    hours: doublePrecision("hours").notNull().default(0),
    jobsCompleted: integer("jobs_completed").notNull().default(0),
    /** Inputs and year-to-date figures used, so the calculation can be reproduced exactly. */
    calculation: jsonb("calculation").notNull().default({}),
    paidAt: tstz("paid_at"),
    paymentMethod: text("payment_method"),
    paymentReference: text("payment_reference"),
    paidBy: uuid("paid_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("pay_stubs_run_user_uq").on(t.payRunId, t.userId), index("pay_stubs_user_idx").on(t.organizationId, t.userId)],
);

export const payStubLines = pgTable(
  "pay_stub_lines",
  {
    id: id(),
    organizationId: org(),
    payStubId: uuid("pay_stub_id")
      .notNull()
      .references(() => payStubs.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // hourly | per_job | job_percent | commission | vacation | adjustment | tips
    description: text("description").notNull(),
    quantity: doublePrecision("quantity"),
    /** Rate snapshot: cents or basis points depending on kind. */
    rate: bigint("rate", { mode: "number" }),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    timeEntryId: uuid("time_entry_id"),
    jobId: uuid("job_id"),
    payRateId: uuid("pay_rate_id"),
  },
  (t) => [index("pay_stub_lines_stub_idx").on(t.payStubId)],
);

export const payAdjustments = pgTable("pay_adjustments", {
  id: id(),
  organizationId: org(),
  userId: person(),
  payRunId: uuid("pay_run_id").references(() => payRuns.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
  taxable: boolean("taxable").notNull().default(true),
  createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

/** Source deductions owed to the CRA for a month (employee deductions + employer CPP/EI). */
export const remittances = pgTable(
  "remittances",
  {
    id: id(),
    organizationId: org(),
    period: text("period").notNull(), // YYYY-MM
    amountDueCents: money("amount_due_cents"),
    dueDate: date("due_date").notNull(),
    remittedOn: date("remitted_on"),
    reference: text("reference"),
    recordedBy: uuid("recorded_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("remittances_org_period_uq").on(t.organizationId, t.period)],
);

/**
 * Official payroll parameters for one jurisdiction ("CA" federal + CPP/EI, or a province) from one CRA T4127 edition.
 * Entered from the published guide and marked verified by a person before any pay run can use them.
 */
export const payrollRuleSets = pgTable(
  "payroll_rule_sets",
  {
    id: id(),
    organizationId: org(),
    jurisdiction: text("jurisdiction").notNull(), // "CA" or a province code
    effectiveFrom: date("effective_from").notNull(),
    edition: text("edition").notNull(), // e.g. "T4127 January 2027 (122nd edition)"
    parameters: jsonb("parameters").notNull(),
    sourceUrl: text("source_url"),
    verifiedAt: tstz("verified_at"),
    verifiedBy: uuid("verified_by").references(() => user.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("payroll_rule_sets_uq").on(t.organizationId, t.jurisdiction, t.effectiveFrom)],
);

// ---------- Onboarding ----------

export type OnboardingKind = "agreement" | "video" | "task";

/**
 * What a new person reads, signs or watches before they start. Agreements are signed by typing a full name;
 * the company side is signed once by the owner (organization settings: onboardingSigner).
 */
export const onboardingItems = pgTable(
  "onboarding_items",
  {
    id: id(),
    organizationId: org(),
    kind: text("kind").$type<OnboardingKind>().notNull(),
    title: text("title").notNull(),
    /** Agreement text, or what to watch for in a video, or task instructions. */
    body: text("body"),
    /** Video link (YouTube, Vimeo, Loom, Google Drive…). */
    url: text("url"),
    required: boolean("required").notNull().default(true),
    /** An agreement can be the business's own PDF instead of pasted text. Stored in object storage, kept exactly as uploaded. */
    fileKey: text("file_key"),
    fileName: text("file_name"),
    /** SHA-256 of the PDF bytes, kept with each signature as proof of what was signed. */
    fileHash: text("file_hash"),
    /** Who has to do it. Null means everyone; otherwise only these people see it and it only counts for them. */
    assignedUserIds: uuid("assigned_user_ids").array(),
    sort: integer("sort").notNull().default(0),
    archivedAt: tstz("archived_at"),
    ...timestamps(),
  },
  (t) => [index("onboarding_items_org_idx").on(t.organizationId, t.sort)],
);

export const onboardingCompletions = pgTable(
  "onboarding_completions",
  {
    id: id(),
    organizationId: org(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => onboardingItems.id, { onDelete: "cascade" }),
    userId: person(),
    /** Typed full name for agreements. */
    signedName: text("signed_name"),
    /** Copy of the agreement text as it was when signed. */
    signedBody: text("signed_body"),
    /** The name they printed by hand on the pad (PNG data URL). */
    signatureImage: text("signature_image"),
    ip: text("ip"),
    completedAt: tstz("completed_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("onboarding_completions_uq").on(t.itemId, t.userId)],
);

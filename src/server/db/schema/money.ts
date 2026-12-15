import { bigint, boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { addresses, customers } from "./crm";
import { files, jobs } from "./ops";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const money = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);

// ---------------- Invoices ----------------

export const invoiceStatus = pgEnum("invoice_status", ["draft", "open", "partially_paid", "paid", "void"]);

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    organizationId: org(),
    number: integer("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    /** Set on the invoice for a whole plan term billed up front, so automations can tell it's a service-plan invoice. */
    servicePlanId: uuid("service_plan_id"),
    addressId: uuid("address_id").references(() => addresses.id),
    status: invoiceStatus("status").notNull().default("draft"),
    issuedAt: tstz("issued_at"),
    dueDate: date("due_date"),
    discountType: text("discount_type").notNull().default("none"),
    discountValue: money("discount_value"),
    subtotalCents: money("subtotal_cents"),
    discountCents: money("discount_cents"),
    taxCents: money("tax_cents"),
    totalCents: money("total_cents"),
    /** Maintained from payments/refunds; excludes tips. */
    amountPaidCents: money("amount_paid_cents"),
    amountRefundedCents: money("amount_refunded_cents"),
    tipCents: money("tip_cents"),
    notes: text("notes"),
    terms: text("terms"),
    /** Before and after photos from the job: a look from the picker, "none", or null to follow the business's default. */
    beforeAfterLayout: text("before_after_layout"),
    publicToken: text("public_token").notNull().unique(),
    sentAt: tstz("sent_at"),
    viewedAt: tstz("viewed_at"),
    lastReminderAt: tstz("last_reminder_at"),
    remindersSent: integer("reminders_sent").notNull().default(0),
    paidAt: tstz("paid_at"),
    voidedAt: tstz("voided_at"),
    voidReason: text("void_reason"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("invoices_org_number_uq").on(t.organizationId, t.number),
    index("invoices_org_status_idx").on(t.organizationId, t.status),
    index("invoices_customer_idx").on(t.organizationId, t.customerId),
    index("invoices_job_idx").on(t.jobId),
  ],
);

export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: id(),
    organizationId: org(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    quantity: numeric("quantity", { precision: 12, scale: 2, mode: "number" }).notNull().default(1),
    unitPriceCents: bigint("unit_price_cents", { mode: "number" }).notNull(),
    taxRateBps: integer("tax_rate_bps"),
    lineTotalCents: money("line_total_cents"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("invoice_items_invoice_idx").on(t.invoiceId)],
);

// ---------------- Payments ----------------

export const paymentProvider = pgEnum("payment_provider", ["manual", "stripe"]);
export const paymentMethodKind = pgEnum("payment_method_kind", ["cash", "etransfer", "cheque", "card", "other"]);
export const paymentState = pgEnum("payment_state", ["pending", "succeeded", "failed", "canceled"]);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    organizationId: org(),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    provider: paymentProvider("provider").notNull(),
    method: paymentMethodKind("method").notNull(),
    status: paymentState("status").notNull(),
    /** Applied to the invoice (excludes tip). */
    amountCents: money("amount_cents"),
    tipCents: money("tip_cents"),
    feeCents: money("fee_cents"),
    /** Provider object id (e.g. Stripe PaymentIntent). Unique so webhooks can't double-record. */
    providerRef: text("provider_ref"),
    providerCheckoutRef: text("provider_checkout_ref"),
    /** Connected Stripe account the charge was made on (null = the platform's own account). */
    providerAccount: text("provider_account"),
    reference: text("reference"),
    failureReason: text("failure_reason"),
    receivedAt: tstz("received_at"),
    recordedBy: uuid("recorded_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("payments_provider_ref_uq").on(t.provider, t.providerRef),
    uniqueIndex("payments_checkout_ref_uq").on(t.provider, t.providerCheckoutRef),
    index("payments_org_received_idx").on(t.organizationId, t.receivedAt),
    index("payments_invoice_idx").on(t.invoiceId),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    organizationId: org(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id),
    amountCents: money("amount_cents"),
    reason: text("reason"),
    status: paymentState("status").notNull(),
    providerRef: text("provider_ref"),
    refundedAt: tstz("refunded_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("refunds_provider_ref_uq").on(t.providerRef), index("refunds_payment_idx").on(t.paymentId)],
);

export const disputes = pgTable(
  "disputes",
  {
    id: id(),
    organizationId: org(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id),
    providerRef: text("provider_ref").notNull().unique(),
    status: text("status").notNull(),
    reason: text("reason"),
    amountCents: money("amount_cents"),
    evidenceDueBy: tstz("evidence_due_by"),
    openedAt: tstz("opened_at").notNull().defaultNow(),
    closedAt: tstz("closed_at"),
    ...timestamps(),
  },
  (t) => [index("disputes_org_idx").on(t.organizationId)],
);

/** Every inbound provider webhook, deduplicated by (provider, event_id). No tenant column: resolved during processing. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    organizationId: uuid("organization_id"),
    payload: jsonb("payload").notNull(),
    receivedAt: tstz("received_at").notNull().defaultNow(),
    processedAt: tstz("processed_at"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
  },
  (t) => [uniqueIndex("webhook_events_provider_event_uq").on(t.provider, t.eventId)],
);

export const customerPaymentProfiles = pgTable(
  "customer_payment_profiles",
  {
    id: id(),
    organizationId: org(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    provider: paymentProvider("provider").notNull(),
    providerCustomerId: text("provider_customer_id").notNull(),
    defaultPaymentMethodId: text("default_payment_method_id"),
    brand: text("brand"),
    last4: text("last4"),
    expMonth: integer("exp_month"),
    expYear: integer("exp_year"),
    consentText: text("consent_text"),
    consentedAt: tstz("consented_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("cpp_customer_provider_uq").on(t.customerId, t.provider)],
);

// ---------------- Bookkeeping ----------------

export const accountType = pgEnum("account_type", ["asset", "liability", "equity", "income", "expense"]);

export const ledgerAccounts = pgTable(
  "ledger_accounts",
  {
    id: id(),
    organizationId: org(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    type: accountType("type").notNull(),
    /** Stable key for accounts the system posts to (ar, hst_payable, ...). */
    systemKey: text("system_key"),
    isContra: boolean("is_contra").notNull().default(false),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("ledger_accounts_org_code_uq").on(t.organizationId, t.code), uniqueIndex("ledger_accounts_org_key_uq").on(t.organizationId, t.systemKey)],
);

export const journalEntries = pgTable(
  "journal_entries",
  {
    id: id(),
    organizationId: org(),
    entryDate: date("entry_date").notNull(),
    memo: text("memo").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id"),
    /** What happened to the source (issued, paid, refunded, voided...). With source, makes posting idempotent. */
    sourceEvent: text("source_event").notNull(),
    reversalOf: uuid("reversal_of"),
    createdBy: uuid("created_by"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("journal_entries_source_uq").on(t.organizationId, t.sourceType, t.sourceId, t.sourceEvent),
    index("journal_entries_org_date_idx").on(t.organizationId, t.entryDate),
  ],
);

export const journalLines = pgTable(
  "journal_lines",
  {
    id: id(),
    organizationId: org(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => journalEntries.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => ledgerAccounts.id),
    debitCents: money("debit_cents"),
    creditCents: money("credit_cents"),
    memo: text("memo"),
  },
  (t) => [index("journal_lines_entry_idx").on(t.entryId), index("journal_lines_account_idx").on(t.organizationId, t.accountId)],
);

// ---------------- Expenses ----------------

export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => ledgerAccounts.id),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("expense_categories_org_name_uq").on(t.organizationId, t.name)],
);

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    organizationId: org(),
    vendor: text("vendor").notNull(),
    description: text("description"),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => expenseCategories.id),
    /** Pre-tax amount */
    amountCents: money("amount_cents"),
    /** GST/HST paid (claimable input tax credit) */
    taxCents: money("tax_cents"),
    totalCents: money("total_cents"),
    incurredOn: date("incurred_on").notNull(),
    paymentMethod: text("payment_method").notNull().default("card"),
    paidFrom: text("paid_from").notNull().default("bank"),
    receiptFileId: uuid("receipt_file_id").references(() => files.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    ocr: jsonb("ocr"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("expenses_org_date_idx").on(t.organizationId, t.incurredOn), index("expenses_category_idx").on(t.categoryId)],
);

// ---------------- Bank reconciliation ----------------

export const bankTransactions = pgTable(
  "bank_transactions",
  {
    id: id(),
    organizationId: org(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => ledgerAccounts.id),
    postedOn: date("posted_on").notNull(),
    description: text("description").notNull(),
    /** + money in, − money out */
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    fingerprint: text("fingerprint").notNull(),
    importBatch: text("import_batch"),
    matchedEntryId: uuid("matched_entry_id").references(() => journalEntries.id, { onDelete: "set null" }),
    reconciledAt: tstz("reconciled_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("bank_tx_fingerprint_uq").on(t.organizationId, t.fingerprint), index("bank_tx_org_date_idx").on(t.organizationId, t.postedOn)],
);

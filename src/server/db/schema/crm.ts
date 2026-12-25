import { boolean, doublePrecision, index, integer, jsonb, pgEnum, pgTable, text, uniqueIndex, uuid, char, bigint } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { TaskRepeat } from "@/lib/repeats";
import { id, softDelete, timestamps, tstz } from "./_helpers";
import { organizations, taxRates } from "./core";
import { user } from "./auth";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

// ---------------- Price book ----------------

export const serviceCategories = pgTable(
  "service_categories",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex("service_categories_org_name_uq").on(t.organizationId, t.name)],
);

export const serviceUnit = pgEnum("service_unit", ["flat", "each", "hour", "sqft", "linear_ft", "window", "story"]);

export const services = pgTable(
  "services",
  {
    id: id(),
    organizationId: org(),
    categoryId: uuid("category_id").references(() => serviceCategories.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    unit: serviceUnit("unit").notNull().default("flat"),
    defaultPriceCents: bigint("default_price_cents", { mode: "number" }).notNull().default(0),
    defaultDurationMinutes: integer("default_duration_minutes").notNull().default(60),
    color: text("color"),
    taxable: boolean("taxable").notNull().default(true),
    taxRateId: uuid("tax_rate_id").references(() => taxRates.id, { onDelete: "set null" }),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [index("services_org_idx").on(t.organizationId, t.active)],
);

// ---------------- Custom fields ----------------

export const customFieldEntity = pgEnum("custom_field_entity", ["customer", "lead", "job"]);
export const customFieldType = pgEnum("custom_field_type", ["text", "number", "date", "select", "checkbox"]);

export const customFieldDefinitions = pgTable(
  "custom_field_definitions",
  {
    id: id(),
    organizationId: org(),
    entity: customFieldEntity("entity").notNull(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    type: customFieldType("type").notNull().default("text"),
    options: text("options").array().notNull().default(sql`'{}'::text[]`),
    required: boolean("required").notNull().default(false),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex("custom_fields_org_entity_key_uq").on(t.organizationId, t.entity, t.key)],
);

// ---------------- Tracked links & QR codes ----------------

/**
 * One named QR code or short link per sign, flyer or ad ("$50 off yard sign"). Scanning goes through /r/{code},
 * which counts the scan and opens the quote form; leads from it carry the link's id so each sign gets its own count.
 */
export const trackingLinks = pgTable(
  "tracking_links",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Short public code in the URL. */
    code: text("code").notNull(),
    /** quote = the request-a-quote page; form = one of the website forms; social:facebook and so on = the quote page, from posts there. */
    target: text("target").notNull().default("quote"),
    formId: uuid("form_id"),
    /** Offer or note printed on the sign, shown on the lead. */
    offer: text("offer"),
    scans: integer("scans").notNull().default(0),
    lastScanAt: tstz("last_scan_at"),
    archivedAt: tstz("archived_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("tracking_links_code_uq").on(t.code)],
);

// ---------------- Lead sources ----------------

export const leadSources = pgTable(
  "lead_sources",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    key: text("key").notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex("lead_sources_org_key_uq").on(t.organizationId, t.key)],
);

// ---------------- Customers ----------------

export const customerType = pgEnum("customer_type", ["residential", "commercial"]);

export const customers = pgTable(
  "customers",
  {
    id: id(),
    organizationId: org(),
    type: customerType("type").notNull().default("residential"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    companyName: text("company_name"),
    /** Denormalized "First Last" or company name; maintained by the app for search & sorting. */
    displayName: text("display_name").notNull(),
    email: text("email"),
    phone: text("phone"),
    /** Digits only, last 10 — used for duplicate detection and inbound SMS matching. */
    phoneNormalized: text("phone_normalized"),
    altPhone: text("alt_phone"),
    /** Private link to the customer's hub (quotes, invoices, plans, visits). Made the first time it's shared. */
    portalToken: text("portal_token").unique(),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    leadSourceId: uuid("lead_source_id").references(() => leadSources.id, { onDelete: "set null" }),
    referredByCustomerId: uuid("referred_by_customer_id"),
    /** Their own answer to "How did you hear about us?". Empty when they skipped it. */
    heardAbout: text("heard_about"),
    /** The code in this customer's "refer a neighbour" link. Made the first time the link is shown. */
    referralCode: text("referral_code"),
    /** The owner marked the thank-you for referring this customer as given. */
    referralRewardedAt: tstz("referral_rewarded_at"),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().notNull().default({}),
    smsOptIn: boolean("sms_opt_in").notNull().default(true),
    emailOptIn: boolean("email_opt_in").notNull().default(true),
    marketingConsentAt: tstz("marketing_consent_at"),
    marketingConsentSource: text("marketing_consent_source"),
    cardOnFile: boolean("card_on_file").notNull().default(false),
    /** Kept off the "Due for service" list until this time (snoozed, or far in the future for "not coming back"). */
    rebookHiddenUntil: tstz("rebook_hidden_until"),
    archivedAt: tstz("archived_at"),
    mergedIntoId: uuid("merged_into_id"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    index("customers_org_name_idx").on(t.organizationId, t.displayName),
    index("customers_org_phone_idx").on(t.organizationId, t.phoneNormalized),
    index("customers_org_email_idx").on(t.organizationId, t.email),
    index("customers_org_created_idx").on(t.organizationId, t.createdAt),
    uniqueIndex("customers_referral_code_uq").on(t.referralCode),
  ],
);

export const addresses = pgTable(
  "addresses",
  {
    id: id(),
    organizationId: org(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    label: text("label"),
    line1: text("line1").notNull(),
    line2: text("line2"),
    city: text("city"),
    province: char("province", { length: 2 }),
    postalCode: text("postal_code"),
    country: char("country", { length: 2 }).notNull().default("CA"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    accessNotes: text("access_notes"),
    isPrimary: boolean("is_primary").notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("addresses_customer_idx").on(t.organizationId, t.customerId)],
);

// ---------------- Notes & tasks (attach to any record) ----------------

export const notes = pgTable(
  "notes",
  {
    id: id(),
    organizationId: org(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    authorId: uuid("author_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("notes_entity_idx").on(t.organizationId, t.entityType, t.entityId)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    organizationId: org(),
    title: text("title").notNull(),
    description: text("description"),
    dueAt: tstz("due_at"),
    assigneeId: uuid("assignee_id").references(() => user.id, { onDelete: "set null" }),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    completedAt: tstz("completed_at"),
    completedBy: uuid("completed_by").references(() => user.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    /** Checking it off makes the next one, with the same words and person. */
    repeat: jsonb("repeat").$type<TaskRepeat>(),
    /** Set when created by an automation/system rule, for duplicate prevention. */
    sourceKey: text("source_key"),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    index("tasks_assignee_idx").on(t.organizationId, t.assigneeId, t.completedAt),
    index("tasks_entity_idx").on(t.organizationId, t.entityType, t.entityId),
    uniqueIndex("tasks_source_key_uq").on(t.organizationId, t.sourceKey),
  ],
);

// ---------------- Leads ----------------

export const leadStageKind = pgEnum("lead_stage_kind", ["open", "won", "lost"]);

export const leadStages = pgTable(
  "lead_stages",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    kind: leadStageKind("kind").notNull().default("open"),
    color: text("color").notNull().default("#64748b"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [index("lead_stages_org_idx").on(t.organizationId, t.sortOrder)],
);

export const leads = pgTable(
  "leads",
  {
    id: id(),
    organizationId: org(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    companyName: text("company_name"),
    displayName: text("display_name").notNull(),
    email: text("email"),
    phone: text("phone"),
    phoneNormalized: text("phone_normalized"),
    addressLine1: text("address_line1"),
    city: text("city"),
    province: char("province", { length: 2 }),
    postalCode: text("postal_code"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => leadStages.id),
    sourceId: uuid("source_id").references(() => leadSources.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "set null" }),
    estimatedValueCents: bigint("estimated_value_cents", { mode: "number" }),
    servicesInterested: text("services_interested").array().notNull().default(sql`'{}'::text[]`),
    message: text("message"),
    /** Express consent to promotional messages (CASL), e.g. ticked on the quote form. */
    marketingConsentAt: tstz("marketing_consent_at"),
    marketingConsentSource: text("marketing_consent_source"),
    lostReason: text("lost_reason"),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    trackingLinkId: uuid("tracking_link_id").references(() => trackingLinks.id, { onDelete: "set null" }),
    /** The customer whose "refer a neighbour" link this person came through. */
    referredByCustomerId: uuid("referred_by_customer_id"),
    /** Their own answer to "How did you hear about us?", kept apart from the source, which an ad click can set. */
    heardAbout: text("heard_about"),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().notNull().default({}),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    convertedAt: tstz("converted_at"),
    lastContactedAt: tstz("last_contacted_at"),
    stageChangedAt: tstz("stage_changed_at").notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    index("leads_org_stage_idx").on(t.organizationId, t.stageId),
    index("leads_org_phone_idx").on(t.organizationId, t.phoneNormalized),
    index("leads_org_email_idx").on(t.organizationId, t.email),
    index("leads_org_created_idx").on(t.organizationId, t.createdAt),
  ],
);

import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  primaryKey,
  char,
  doublePrecision,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { id, softDelete, timestamps, tstz } from "./_helpers";
import { user } from "./auth";

export type BusinessHours = Record<
  "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
  { open: string; close: string } | null
>;

export type OrgSettings = {
  /** Country the ready-made agreement templates were seeded for. Set once so a deleted template stays deleted. */
  agreementsSeeded?: string;
  /** 2: ready-made plan agreements carry the on/off switches (insured, tracks, ...). */
  agreementsVersion?: number;
  /** Same, for the employee agreements. */
  staffAgreementsSeeded?: string;
  /** The Squall plan the owner picked. The team size can still push it up to a bigger plan. */
  plan?: string;
  /** Who signs staff agreements for the company. Signature is the typed name in a script font. */
  onboardingSigner?: { name: string; title?: string };
  /** Secret in the URL card-reader platforms (Nayax, Cantaloupe, via Zapier/Make…) post live vending sales to. */
  vendingFeedToken?: string;
  /** Outbound: people who can't see reports only see their own prospects. */
  ownProspectsOnly?: boolean;
  /** Pages each role sees in its menu, by role key. Missing = every page the role is allowed. */
  roleMenus?: Record<string, string[]>;
  bookingIntervalMinutes?: number;
  minJobPriceCents?: number;
  minJobDurationMinutes?: number;
  defaultTravelBufferMinutes?: number;
  googleReviewUrl?: string;
  /** Review requests: whether to ask for stars on our own page first. */
  reviews?: import("@/lib/reviews").ReviewSettings;
  /** The chat bubble on the business's own website. */
  webChat?: import("@/lib/web-chat").WebChatSettings;
  confirmationTerms?: string;
  invoiceDueDays?: number;
  estimateValidDays?: number;
  minBookingNoticeHours?: number;
  /** Online booking: how long the arrival window is that customers pick (minutes), and the most windows shown per day. */
  onlineWindowMinutes?: number;
  onlineMaxPerDay?: number;
  /** How invoices and estimates look, and their default terms. */
  documents?: import("@/lib/doc-style").DocStyle;
  /** Shown on invoices for non-card payments, e.g. e-Transfer address. */
  paymentInstructions?: string;
  /** Add 15% tax to new estimates, invoices, jobs and plans (can be switched per document). Default on. */
  chargeTax?: boolean;
  /** "Due for service": how many days until a customer with only one visit is due again. Blank = by trade. */
  rebookDays?: number;
  /** Weather warnings: the rain, wind and cold that stop work outside. Missing fields use the trade's defaults. */
  weather?: import("@/lib/weather").WxSettings;
  /** "Refer a neighbour": on lets customers share a personal link from their hub; reward is the thank-you text they see. */
  referrals?: { enabled: boolean; reward?: string; cards?: import("@/lib/referral-cards").ReferralCardSettings };
  /** Instant owner alert on a new lead, the speed-to-lead text and the missed-call text. */
  leadResponse?: import("@/lib/lead-response").LeadResponseSettings;
  /** Printable gift certificates: design, and whether customers can buy them on the website. */
  giftCertificates?: import("@/lib/gift-certificates").GiftCertSettings;
  /** Monthly completed-revenue goal shown on the dashboard. */
  monthlyRevenueGoalCents?: number;
  /** A made-up business for looking around: never sends texts or emails, can't take card payments. */
  demo?: boolean;
  /** Meta (Facebook/Instagram) Pixel for the business's ads: hosted forms report a Lead to it. */
  metaPixelId?: string | null;
  /** What the owner knows is coming (closed months, hires), used by the 12-month forecast. */
  forecastPlan?: { closedMonths?: number[]; changes?: { id: string; month: string; kind: "tech" | "rep" | "truck" | "price" | "other"; label: string; effect: number; qty?: number }[] };
  /**
   * The owner's revenue goal and the numbers the goal planner works from. Blank numbers fall back to the
   * business's own history (win rate starts at 30%).
   */
  goalPlan?: {
    goalCents?: number | null;
    /** What the goal measures: the year's revenue, or ARR (the yearly value of running service plans). */
    kind?: "revenue" | "arr";
    period?: "month" | "year";
    winRate?: number | null;
    workDaysPerWeek?: number | null;
    jobsPerTechDay?: number | null;
    avgJobCents?: number | null;
    plansPerMonth?: number | null;
    /** Older saves: share of one-off customers who sign a plan. The mix below replaces it. */
    planWinRate?: number | null;
    planPriceCents?: number | null;
    /** What new customers choose, as shares that add to 1. */
    mix?: { quarterly: number; triannual: number; biannual: number; oneTime: number } | null;
    /** Share of plan customers who renew each year. */
    retention?: number | null;
    /** Answers to the bottleneck questions, by question key. */
    answers?: Record<string, string>;
  };
  /** Sign-up answers: what they want first and how big the team is. Orders the first-week checklist. */
  onboarding?: { goal?: "paid" | "schedule" | "quotes" | "doors"; teamSize?: "solo" | "small" | "medium" | "large"; hidden?: boolean };
  /** Holiday lighting: price per foot by run type, extras and minimum. */
  lighting?: Partial<import("@/lib/lighting").LightingPrices>;
  /** Bin cleaning: days after the garbage pickup that bins are cleaned (0 = same day, after the truck). */
  bins?: { cleanOffsetDays?: number };
  /** Car detailing: prices per vehicle size and condition extras. */
  detailing?: Partial<import("@/lib/detailing").DetailingPrices>;
  /** Answers to each trade's sign-up question. */
  trades?: { lightingMode?: "seasonal" | "permanent" | "both"; binArea?: string; detailingMode?: "mobile" | "shop" | "both" };
};

export type Branding = {
  primaryColor?: string;
  accentColor?: string;
  /** How emails to prospects that go out by themselves look. Missing means plain. */
  emailLook?: "plain" | "logo";
};

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  legalName: text("legal_name"),
  email: text("email"),
  phone: text("phone"),
  website: text("website"),
  addressLine1: text("address_line1"),
  addressLine2: text("address_line2"),
  city: text("city"),
  province: char("province", { length: 2 }).notNull().default("PE"),
  postalCode: text("postal_code"),
  country: char("country", { length: 2 }).notNull().default("CA"),
  /** Where the business address is on the map. Looked up from the address the first time the weather needs it, and cleared when the address changes. */
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  timezone: text("timezone").notNull().default("America/Halifax"),
  currency: char("currency", { length: 3 }).notNull().default("CAD"),
  taxNumber: text("tax_number"),
  logoUrl: text("logo_url"),
  /** Uploaded logo (base64), served publicly at /api/logo/<org id>. Kept small: resized in the browser first. */
  logoData: text("logo_data"),
  logoType: text("logo_type"),
  /** A logo used only on gift certificates (base64), when the business wants a different one. Served at /api/gift-logo/<org id>. */
  giftLogoData: text("gift_logo_data"),
  giftLogoType: text("gift_logo_type"),
  /** The owner's signature image for the "Authorized by" line on gift certificates. */
  giftSignatureData: text("gift_signature_data"),
  giftSignatureType: text("gift_signature_type"),
  branding: jsonb("branding").$type<Branding>().notNull().default({}),
  businessHours: jsonb("business_hours").$type<BusinessHours>().notNull(),
  settings: jsonb("settings").$type<OrgSettings>().notNull().default({}),
  /** Which trades this business runs (see src/lib/industries.ts). Decides which modules show. */
  industries: text("industries").array().notNull().default(sql`'{exterior_cleaning}'::text[]`),
  // --- CRM subscription (this business paying the platform) ---
  /**
   * exempt (the platform owner's own businesses) | comped (free, given by Squall staff, and demos)
   * | trialing | active | past_due | canceled | addon (an extra business billed on another business's subscription)
   */
  billingStatus: text("billing_status").notNull().default("trialing"),
  /** For an extra business ("addon"): the owner's business whose subscription carries it as a secondary plan. */
  billingParentId: uuid("billing_parent_id"),
  trialEndsAt: tstz("trial_ends_at"),
  billingCustomerId: text("billing_customer_id"),
  billingSubscriptionId: text("billing_subscription_id"),
  billingPeriodEnd: tstz("billing_period_end"),
  // --- Set by Squall staff in the admin console ---
  /** A suspended business can sign in and look, but can't change anything. */
  suspendedAt: tstz("suspended_at"),
  suspendedReason: text("suspended_reason"),
  /** Percent off the subscription, until a date (or for good). Applied to Stripe as a coupon. */
  discountPercent: integer("discount_percent"),
  discountUntil: tstz("discount_until"),
  discountNote: text("discount_note"),
  billingCouponId: text("billing_coupon_id"),
  /** Private notes only Squall staff see. */
  adminNote: text("admin_note"),
  // --- The business's own Stripe account (Stripe Connect) for its customers' payments ---
  stripeAccountId: text("stripe_account_id"),
  stripeChargesEnabled: boolean("stripe_charges_enabled").notNull().default(false),
  stripeDetailsSubmitted: boolean("stripe_details_submitted").notNull().default(false),
  ...timestamps(),
  ...softDelete(),
});

export const roles = pgTable(
  "roles",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    isSystem: boolean("is_system").notNull().default(false),
    permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
    ...timestamps(),
  },
  (t) => [uniqueIndex("roles_org_key_uq").on(t.organizationId, t.key)],
);

export const membershipStatus = pgEnum("membership_status", ["active", "deactivated"]);

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id),
    status: membershipStatus("status").notNull().default("active"),
    title: text("title"),
    phone: text("phone"),
    color: text("color"),
    /** Their public profile, shown to customers on job pages: a photo, a short bio and years in the trade. */
    bio: text("bio"),
    yearsExperience: integer("years_experience"),
    photoData: text("photo_data"),
    photoType: text("photo_type"),
    photoUrl: text("photo_url"),
    deactivatedAt: tstz("deactivated_at"),
    /** Secret in this person's calendar subscription link. Null means they have no link. */
    calendarToken: text("calendar_token"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("memberships_org_user_uq").on(t.organizationId, t.userId),
    uniqueIndex("memberships_calendar_token_uq").on(t.calendarToken),
    index("memberships_user_idx").on(t.userId),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name"),
    /** Their mobile, so the invitation is also texted and their team profile starts with it. */
    phone: text("phone"),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").references(() => user.id),
    expiresAt: tstz("expires_at").notNull(),
    acceptedAt: tstz("accepted_at"),
    revokedAt: tstz("revoked_at"),
    ...timestamps(),
  },
  (t) => [index("invitations_org_idx").on(t.organizationId), index("invitations_email_idx").on(t.email)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id"),
    actorType: text("actor_type").notNull().default("user"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    ip: text("ip"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    /** The order within one transaction, where every entry has the same time. */
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity(),
  },
  (t) => [
    index("audit_logs_org_created_idx").on(t.organizationId, t.createdAt),
    index("audit_logs_entity_idx").on(t.organizationId, t.entityType, t.entityId),
  ],
);

// Transactional outbox. Written in the same transaction as the change it describes.
export const domainEvents = pgTable(
  "domain_events",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    payload: jsonb("payload").notNull().default({}),
    actorUserId: uuid("actor_user_id"),
    occurredAt: tstz("occurred_at").notNull().defaultNow(),
  },
  (t) => [
    index("domain_events_org_time_idx").on(t.organizationId, t.occurredAt),
    index("domain_events_type_idx").on(t.type, t.occurredAt),
    index("domain_events_entity_idx").on(t.organizationId, t.entityType, t.entityId),
  ],
);

export const eventConsumptionStatus = pgEnum("event_consumption_status", ["done", "failed", "skipped"]);

// One row per (consumer, event). Guarantees each consumer handles an event at most once successfully.
export const eventConsumptions = pgTable(
  "event_consumptions",
  {
    consumer: text("consumer").notNull(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => domainEvents.id, { onDelete: "cascade" }),
    status: eventConsumptionStatus("status").notNull(),
    attempts: integer("attempts").notNull().default(1),
    lastError: text("last_error"),
    nextAttemptAt: tstz("next_attempt_at"),
    processedAt: tstz("processed_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.consumer, t.eventId] })],
);

export const taxRates = pgTable(
  "tax_rates",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // basis points: 1500 = 15.00%
    rateBps: integer("rate_bps").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [index("tax_rates_org_idx").on(t.organizationId)],
);

/**
 * Days, or hours within them, the business won't take online bookings. Staff can still book those times by hand, and
 * customers see them as fully booked.
 */
export const bookingBlocks = pgTable(
  "booking_blocks",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    dateFrom: date("date_from").notNull(),
    dateTo: date("date_to").notNull(),
    /** Minutes after midnight each day; both null = the whole day. */
    startMinute: integer("start_minute"),
    endMinute: integer("end_minute"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("booking_blocks_org_idx").on(t.organizationId, t.dateFrom, t.dateTo)],
);

/**
 * A link that lets Claude or ChatGPT read the business (and, if allowed, add notes) as the person who made it. Only a
 * hash of the secret is kept, so the full link is shown once, when it is made.
 */
export const mcpLinks = pgTable(
  "mcp_links",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    allowChanges: boolean("allow_changes").notNull().default(false),
    lastUsedAt: tstz("last_used_at"),
    revokedAt: tstz("revoked_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("mcp_links_token_hash_uq").on(t.tokenHash), index("mcp_links_org_idx").on(t.organizationId)],
);

export const holidays = pgTable(
  "holidays",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    name: text("name").notNull(),
    closed: boolean("closed").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("holidays_org_date_uq").on(t.organizationId, t.date)],
);

export const emailStatus = pgEnum("email_status", ["queued", "sent", "delivered", "bounced", "failed", "not_sent"]);

// Every email the system tries to send, with its real outcome.
export const outboundEmails = pgTable(
  "outbound_emails",
  {
    id: id(),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    text: text("text"),
    category: text("category").notNull(),
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    status: emailStatus("status").notNull().default("queued"),
    error: text("error"),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    sentAt: tstz("sent_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("outbound_emails_org_idx").on(t.organizationId, t.createdAt), index("outbound_emails_provider_idx").on(t.providerMessageId)],
);

/** Addresses emails can't go to: they come back, or the person marked one as spam. One row per address and business. */
export const emailProblems = pgTable(
  "email_problems",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Always lower case. */
    address: text("address").notNull(),
    /** bounced | spam */
    kind: text("kind").notNull(),
    /** In plain words, for the screen. */
    reason: text("reason").notNull(),
    at: tstz("at").notNull(),
    /** How often it stopped working. Goes up when it comes back after somebody tried again. */
    times: integer("times").notNull().default(1),
    /** Somebody said to try again. */
    clearedAt: tstz("cleared_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("email_problems_address_uq").on(t.organizationId, t.address)],
);

/** Whether a domain can get email at all, as the internet's address book said. Shared by everybody, names nobody. */
export const mailDomains = pgTable("mail_domains", {
  domain: text("domain").primaryKey(),
  ok: boolean("ok").notNull(),
  checkedAt: tstz("checked_at").notNull(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    readAt: tstz("read_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.organizationId, t.userId, t.createdAt)],
);

export const integrationStatus = pgEnum("integration_status", ["not_connected", "connected", "error"]);

export const integrations = pgTable(
  "integrations",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    status: integrationStatus("status").notNull().default("not_connected"),
    // Non-secret config only. Secrets are stored encrypted in `credentials_encrypted`.
    config: jsonb("config").notNull().default({}),
    credentialsEncrypted: text("credentials_encrypted"),
    lastError: text("last_error"),
    connectedAt: tstz("connected_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("integrations_org_provider_uq").on(t.organizationId, t.provider)],
);

// Per-org sequential numbers (invoice #1001, estimate #2001 ...) without gaps from races.
export const numberSequences = pgTable(
  "number_sequences",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    nextValue: integer("next_value").notNull().default(1001),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.key] })],
);

// People who bring clients to the agency for a commission: the program, who's in it, who they brought, what they're owed.
import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { AffiliateTarget, AffiliateTerms } from "@/lib/affiliates";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { clientAccounts } from "./clients";
import { organizations } from "./core";
import { outboundProspects } from "./outbound";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** One program per agency. */
export const affiliatePrograms = pgTable(
  "affiliate_programs",
  {
    id: id(),
    organizationId: org(),
    /** The public page people ask to join from: /affiliates/{slug}. Only works while open is on. */
    slug: text("slug").notNull(),
    open: boolean("open").notNull().default(false),
    intro: text("intro"),
    /** Extra rules in the agency's own words, shown before someone joins. */
    rules: text("rules"),
    terms: jsonb("terms").$type<AffiliateTerms>().notNull(),
    /** Days a commission waits before it's owed, so a refund can still cancel it. */
    holdDays: integer("hold_days").notNull().default(30),
    /** Days a visitor is remembered after using a link. */
    cookieDays: integer("cookie_days").notNull().default(60),
    /** Where links lead. The first one is the default. */
    targets: jsonb("targets").$type<AffiliateTarget[]>().notNull().default([]),
    ...timestamps(),
  },
  (t) => [uniqueIndex("affiliate_programs_org_uq").on(t.organizationId), uniqueIndex("affiliate_programs_slug_uq").on(t.slug)],
);

export const affiliates = pgTable(
  "affiliates",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    company: text("company"),
    email: text("email").notNull(),
    phone: text("phone"),
    /** Their link: /a/{code}. */
    code: text("code").notNull(),
    /** pending | active | paused | declined */
    status: text("status").notNull().default("pending"),
    /** Their own deal. Null: the program's. */
    terms: jsonb("terms").$type<AffiliateTerms>(),
    /** How they want to be paid, in their words ("Interac to sam@..."). */
    payTo: text("pay_to"),
    /** When they last changed it themselves, so a swapped address gets noticed before money goes to it. */
    payToChangedAt: tstz("pay_to_changed_at"),
    /** What they wrote when they asked to join. */
    pitch: text("pitch"),
    /** The agency's own note. Never shown to them. */
    note: text("note"),
    agreedAt: tstz("agreed_at"),
    approvedAt: tstz("approved_at"),
    /** Goes up when their private page gets a new address, which ends the old one. */
    keyVersion: integer("key_version").notNull().default(1),
    ...timestamps(),
  },
  (t) => [uniqueIndex("affiliates_code_uq").on(t.code), uniqueIndex("affiliates_email_uq").on(t.organizationId, t.email), index("affiliates_org_idx").on(t.organizationId, t.status)],
);

/** Visits to their link, per day. Nothing about the visitor is kept. */
export const affiliateDays = pgTable(
  "affiliate_days",
  {
    organizationId: org(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    visits: integer("visits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.affiliateId, t.day] })],
);

/** Somebody an affiliate brought in: a prospect, a client, or a prospect who became a client. */
export const affiliateReferrals = pgTable(
  "affiliate_referrals",
  {
    id: id(),
    organizationId: org(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "set null" }),
    clientAccountId: uuid("client_account_id").references(() => clientAccounts.id, { onDelete: "set null" }),
    /** link: they used the affiliate's link. manual: the agency said so. */
    via: text("via").notNull().default("link"),
    terms: jsonb("terms").$type<AffiliateTerms>().notNull(),
    /** Set when the agency takes the credit away. Payments after this earn nothing. */
    endedAt: tstz("ended_at"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("affiliate_referrals_client_uq").on(t.clientAccountId).where(sql`${t.endedAt} is null`), index("affiliate_referrals_affiliate_idx").on(t.affiliateId), index("affiliate_referrals_prospect_idx").on(t.prospectId), index("affiliate_referrals_org_idx").on(t.organizationId)],
);

/** Money sent to an affiliate, outside Squall. */
export const affiliatePayouts = pgTable(
  "affiliate_payouts",
  {
    id: id(),
    organizationId: org(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "no action" }),
    cents: integer("cents").notNull(),
    paidOn: date("paid_on").notNull(),
    method: text("method"),
    reference: text("reference"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("affiliate_payouts_org_idx").on(t.organizationId, t.paidOn), index("affiliate_payouts_affiliate_idx").on(t.affiliateId)],
);

/** What an affiliate earned from one payment, or an amount the agency added by hand. */
export const affiliateCommissions = pgTable(
  "affiliate_commissions",
  {
    id: id(),
    organizationId: org(),
    affiliateId: uuid("affiliate_id")
      .notNull()
      .references(() => affiliates.id, { onDelete: "no action" }),
    referralId: uuid("referral_id").references(() => affiliateReferrals.id, { onDelete: "set null" }),
    /** Stripe's id for the client's bill. The same bill never counts twice. */
    invoiceId: text("invoice_id"),
    /** payment | manual | refund (taken off after the commission was already paid out) */
    kind: text("kind").notNull().default("payment"),
    note: text("note"),
    /** Stripe's ids for the money itself, so a refund finds its way back here. */
    paymentRefs: text("payment_refs").array().notNull().default([]),
    /** What the client paid, before tax. */
    paidCents: integer("paid_cents").notNull().default(0),
    /** The same payment with tax, which is what refunds are measured against. */
    grossCents: integer("gross_cents").notNull().default(0),
    refundedCents: integer("refunded_cents").notNull().default(0),
    /** What it earned before any refund, so a second refund is worked out from the same start. */
    fullCents: integer("full_cents").notNull(),
    cents: integer("cents").notNull(),
    earnedAt: tstz("earned_at").notNull(),
    availableAt: tstz("available_at").notNull(),
    voidedAt: tstz("voided_at"),
    voidReason: text("void_reason"),
    payoutId: uuid("payout_id").references(() => affiliatePayouts.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("affiliate_commissions_invoice_uq").on(t.invoiceId).where(sql`${t.kind} = 'payment'`), index("affiliate_commissions_org_idx").on(t.organizationId, t.earnedAt), index("affiliate_commissions_affiliate_idx").on(t.affiliateId, t.payoutId), index("affiliate_commissions_referral_idx").on(t.referralId)],
);

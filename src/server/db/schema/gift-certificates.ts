import { bigint, boolean, date, index, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { customers } from "./crm";
import { invoices } from "./money";
import { user } from "./auth";

/**
 * One row per gift certificate. The code is the number printed on it and read out when someone books.
 * `draft` = a number made but no value yet, `pending_payment` = an online buyer is still at Stripe,
 * `active` = can be used, `used` = fully used, `void` = cancelled.
 */
export const giftCertificates = pgTable(
  "gift_certificates",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    /** Whose it is. Shown in their client portal. Set when made, when used on their bill, or by hand. */
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    status: text("status").notNull().default("draft"),
    valueCents: bigint("value_cents", { mode: "number" }),
    usedCents: bigint("used_cents", { mode: "number" }).notNull().default(0),
    currency: text("currency").notNull().default("CAD"),
    toName: text("to_name").notNull().default(""),
    fromName: text("from_name").notNull().default(""),
    /** Printed on the certificate only when this is on. */
    showNames: boolean("show_names").notNull().default(false),
    message: text("message").notNull().default(""),
    notes: text("notes").notNull().default(""),
    issuedOn: date("issued_on"),
    lastUsedAt: tstz("last_used_at"),
    /** manual (made in the app) | online (bought on the website) */
    source: text("source").notNull().default("manual"),
    purchaserName: text("purchaser_name"),
    purchaserEmail: text("purchaser_email"),
    /** When set, the certificate is also emailed straight to the person it's for. */
    recipientEmail: text("recipient_email"),
    /** digital | shipped */
    delivery: text("delivery").notNull().default("digital"),
    shipTo: jsonb("ship_to").$type<{ name: string; line1: string; line2?: string; city: string; province: string; postalCode: string; country?: string } | null>(),
    shippingCents: bigint("shipping_cents", { mode: "number" }).notNull().default(0),
    shippedAt: tstz("shipped_at"),
    /** Public link token for the buyer's digital copy. */
    token: text("token").notNull(),
    checkoutRef: text("checkout_ref"),
    paymentRef: text("payment_ref"),
    providerAccount: text("provider_account"),
    paidAt: tstz("paid_at"),
    /**
     * Money Stripe took back from an online sale (refunds and disputes), keyed by Stripe's refund or dispute id.
     * `amount` is what was taken back; `taken` is how much of that came off the certificate's value.
     */
    reversals: jsonb("reversals").$type<Record<string, { amount: number; taken: number }>>().notNull().default({}),
    createdBy: uuid("created_by").references(() => user.id),
    ...timestamps(),
  },
  (t) => [uniqueIndex("gift_certificates_code_uq").on(t.code), uniqueIndex("gift_certificates_token_uq").on(t.token), index("gift_certificates_org_idx").on(t.organizationId, t.createdAt), index("gift_certificates_checkout_idx").on(t.checkoutRef), index("gift_certificates_customer_idx").on(t.customerId)],
);

/** Each time part or all of a certificate's value is taken off a bill. */
export const giftCertificateUses = pgTable(
  "gift_certificate_uses",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    certificateId: uuid("certificate_id").notNull().references(() => giftCertificates.id, { onDelete: "cascade" }),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    note: text("note").notNull().default(""),
    createdBy: uuid("created_by").references(() => user.id),
    ...timestamps(),
  },
  (t) => [index("gift_certificate_uses_cert_idx").on(t.certificateId)],
);

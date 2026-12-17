import { bigint, index, integer, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { customers } from "./crm";
import { invoices } from "./money";
import { user } from "./auth";

/**
 * Referral cards: each house (customer) is given a small set, every card worth the same amount off a visit.
 * A card can be used once, by a new customer on their first bill. The house itself can use one of its own cards
 * on a later bill, once enough of the others have been used by new customers. Every card has its own ID.
 * `status`: active | used | void.
 */
export const referralCards = pgTable(
  "referral_cards",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** The house this card was given to. */
    ownerCustomerId: uuid("owner_customer_id").notNull().references(() => customers.id),
    /** 1..n inside the set. */
    slot: integer("slot").notNull(),
    /** The ID printed on the card and read out when it's used. */
    code: text("code").notNull(),
    /** Link token for the digital copy. */
    token: text("token").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("CAD"),
    status: text("status").notNull().default("active"),
    /** Who the house handed it to, if the staff wrote it down. */
    givenTo: text("given_to").notNull().default(""),
    printedAt: tstz("printed_at"),
    /** Filled when used. */
    usedByCustomerId: uuid("used_by_customer_id").references(() => customers.id),
    /** new = a new customer's first bill; owner = the house using one of its own cards. */
    usedAs: text("used_as"),
    usedInvoiceId: uuid("used_invoice_id").references(() => invoices.id),
    usedPaymentId: uuid("used_payment_id"),
    usedAmountCents: bigint("used_amount_cents", { mode: "number" }),
    usedAt: tstz("used_at"),
    voidedAt: tstz("voided_at"),
    voidReason: text("void_reason"),
    createdBy: uuid("created_by").references(() => user.id),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("referral_cards_code_uq").on(t.code),
    uniqueIndex("referral_cards_token_uq").on(t.token),
    uniqueIndex("referral_cards_owner_slot_uq").on(t.ownerCustomerId, t.slot),
    // One card per person in each role, ever: a single new customer can't burn two cards to unlock the house's own.
    uniqueIndex("referral_cards_used_once_uq").on(t.organizationId, t.usedByCustomerId, t.usedAs).where(sql`${t.status} = 'used'`),
    index("referral_cards_org_idx").on(t.organizationId, t.createdAt),
    index("referral_cards_used_by_idx").on(t.usedByCustomerId),
    index("referral_cards_invoice_idx").on(t.usedInvoiceId),
  ],
);

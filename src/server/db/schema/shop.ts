// What the agency sells online: products, coupons and orders. Money and books stay in invoices and payments.
import { bigint, boolean, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { PageStyle } from "@/lib/landing-pages";
import type { OrderLine } from "@/lib/shop";
import type { Choice, Option } from "@/lib/shop-options";
import { id, timestamps, tstz } from "./_helpers";
import { user } from "./auth";
import { outboundBookingTypes, outboundBookings } from "./bookings";
import { organizations } from "./core";
import { courses } from "./courses";
import { invoices } from "./money";
import { outboundProspects } from "./outbound";
import { outboundImages } from "./pages";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const cents = (name: string) => bigint(name, { mode: "number" });

/** One per business. */
export const outboundShops = pgTable(
  "outbound_shops",
  {
    id: id(),
    organizationId: org(),
    title: text("title").notNull(),
    /** The address: /shop/<slug>. Unique across every business. */
    slug: text("slug").notNull(),
    intro: text("intro"),
    style: jsonb("style").$type<PageStyle>().notNull(),
    /** The shop page itself. A product can also be sold on a landing page or by its own link while this is off. */
    live: boolean("live").notNull().default(false),
    /** One price for sending things, whatever is in the box. */
    shippingCents: cents("shipping_cents").notNull().default(0),
    /** Refunds and delivery, in the agency's words. Shown before anybody pays. */
    terms: text("terms"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_shops_org_uq").on(t.organizationId), uniqueIndex("outbound_shops_slug_uq").on(t.slug)],
);

export const outboundProducts = pgTable(
  "outbound_products",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    /** The address inside the shop. */
    slug: text("slug").notNull(),
    summary: text("summary"),
    body: text("body").notNull().default(""),
    imageId: uuid("image_id").references(() => outboundImages.id, { onDelete: "set null" }),
    imageAlt: text("image_alt"),
    /** Before tax. */
    priceCents: cents("price_cents").notNull(),
    /** month | year: their card is charged again every time. Null: paid once. */
    every: text("every"),
    /** Paid off after this many payments. Null: until somebody stops it. */
    payments: integer("payments"),
    taxable: boolean("taxable").notNull().default(true),
    /** Needs an address to send it to. */
    ships: boolean("ships").notNull().default(false),
    /** How many are left. Null: as many as people want. */
    stock: integer("stock"),
    /** What buyers pick, like a size and a color. Empty: there's only one kind. */
    options: jsonb("options").$type<Option[]>().notNull().default([]),
    /** Every combination of those, with its own price and stock. The price above is then the lowest one, and the stock above stays empty. */
    choices: jsonb("choices").$type<Choice[]>().notNull().default([]),
    /** Can be bought. */
    live: boolean("live").notNull().default(false),
    /** Shows in the shop. Off: only people with the link, or on a landing page. */
    listed: boolean("listed").notNull().default(true),
    /** What the buyer gets: words, a link, a place in a course, a time to meet. */
    thanks: text("thanks"),
    link: text("link"),
    linkLabel: text("link_label"),
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "set null" }),
    bookingId: uuid("booking_id").references(() => outboundBookingTypes.id, { onDelete: "set null" }),
    tag: text("tag"),
    /** Offered next to this one on the order form, never ticked beforehand. */
    addonId: uuid("addon_id").references((): AnyPgColumn => outboundProducts.id, { onDelete: "set null" }),
    addonText: text("addon_text"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_products_slug_uq").on(t.organizationId, t.slug), index("outbound_products_org_idx").on(t.organizationId, t.sortOrder)],
);

export const outboundCoupons = pgTable(
  "outbound_coupons",
  {
    id: id(),
    organizationId: org(),
    /** Capitals and digits only, so it doesn't matter how somebody types it. */
    code: text("code").notNull(),
    /** One of the two. */
    percent: integer("percent"),
    amountCents: cents("amount_cents"),
    /** Null: everything in the order. */
    productId: uuid("product_id").references(() => outboundProducts.id, { onDelete: "cascade" }),
    maxUses: integer("max_uses"),
    /** The last day it works, on the agency's own clock. */
    endsOn: date("ends_on"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_coupons_code_uq").on(t.organizationId, t.code)],
);

export const outboundOrders = pgTable(
  "outbound_orders",
  {
    id: id(),
    organizationId: org(),
    /** Given once it's paid, so numbers have no gaps. */
    number: integer("number"),
    /** pending | paid | left. Left: they started to pay and didn't finish. */
    status: text("status").notNull().default("pending"),
    /** Names and prices as they were. Changing a product later doesn't change an order. */
    lines: jsonb("lines").$type<OrderLine[]>().notNull(),
    couponId: uuid("coupon_id").references(() => outboundCoupons.id, { onDelete: "set null" }),
    couponCode: text("coupon_code"),
    currency: text("currency").notNull(),
    itemsCents: cents("items_cents").notNull(),
    discountCents: cents("discount_cents").notNull().default(0),
    shippingCents: cents("shipping_cents").notNull().default(0),
    taxCents: cents("tax_cents").notNull().default(0),
    totalCents: cents("total_cents").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    company: text("company"),
    shipTo: jsonb("ship_to").$type<{ line1: string; line2?: string; city: string; region: string; postalCode: string; country: string } | null>(),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "set null" }),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    /** The meeting this pays for. */
    bookingId: uuid("booking_id").references(() => outboundBookings.id, { onDelete: "set null" }),
    /** Somebody on the team asked for this payment by link. */
    requestId: uuid("request_id").references(() => outboundPayRequests.id, { onDelete: "set null" }),
    /** Set on the order that started a subscription and on every payment after it. */
    subscriptionId: uuid("subscription_id").references((): AnyPgColumn => outboundSubscriptions.id, { onDelete: "set null" }),
    /** A later payment, not something somebody ordered. */
    renewal: boolean("renewal").notNull().default(false),
    /** Stripe's own bill behind this payment, so none is ever written down twice. */
    billRef: text("bill_ref"),
    /** Courses opened by this order, and whether the place was new. Only a new place is shown on screen. */
    places: jsonb("places").$type<{ courseId: string; memberId: string; isNew: boolean }[]>().notNull().default([]),
    checkoutRef: text("checkout_ref"),
    /** The Stripe account it's paid into. Only that account can say it was paid. */
    providerAccount: text("provider_account"),
    /** What they picked is held for them until then. */
    expiresAt: tstz("expires_at").notNull(),
    paidAt: tstz("paid_at"),
    shippedAt: tstz("shipped_at"),
    /** Something to look at: sold more than there was, or paid the wrong amount. */
    problem: text("problem"),
    ...timestamps(),
  },
  (t) => [index("outbound_orders_org_idx").on(t.organizationId, t.createdAt), index("outbound_orders_waiting_idx").on(t.status, t.expiresAt), index("outbound_orders_prospect_idx").on(t.prospectId), index("outbound_orders_coupon_idx").on(t.couponId), index("outbound_orders_invoice_idx").on(t.invoiceId), index("outbound_orders_booking_idx").on(t.bookingId), index("outbound_orders_subscription_idx").on(t.subscriptionId), index("outbound_orders_request_idx").on(t.requestId), uniqueIndex("outbound_orders_bill_uq").on(t.billRef)],
);

/** An amount somebody on the team asked a prospect to pay by link. Paying it makes an order like any other. */
export const outboundPayRequests = pgTable(
  "outbound_pay_requests",
  {
    id: id(),
    organizationId: org(),
    prospectId: uuid("prospect_id")
      .notNull()
      .references(() => outboundProspects.id, { onDelete: "cascade" }),
    what: text("what").notNull(),
    note: text("note"),
    currency: text("currency").notNull(),
    amountCents: cents("amount_cents").notNull(),
    taxBps: integer("tax_bps"),
    taxCents: cents("tax_cents").notNull().default(0),
    totalCents: cents("total_cents").notNull(),
    /** open | paid | canceled */
    status: text("status").notNull().default("open"),
    /** The first time the link went out, by message or by hand. */
    sentAt: tstz("sent_at"),
    openedAt: tstz("opened_at"),
    closedAt: tstz("closed_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("outbound_pay_requests_org_idx").on(t.organizationId, t.status, t.createdAt), index("outbound_pay_requests_prospect_idx").on(t.prospectId)],
);

/** Something somebody pays for every month or year. Stripe charges the card; this is what it last said. */
export const outboundSubscriptions = pgTable(
  "outbound_subscriptions",
  {
    id: id(),
    organizationId: org(),
    /** The order that started it. Its page is where the buyer looks after it. */
    orderId: uuid("order_id")
      .notNull()
      .references((): AnyPgColumn => outboundOrders.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").references(() => outboundProspects.id, { onDelete: "set null" }),
    /** What they agreed to. Changing the product later doesn't change it. */
    line: jsonb("line").$type<OrderLine>().notNull(),
    every: text("every").notNull(),
    payments: integer("payments"),
    currency: text("currency").notNull(),
    /** One payment, before tax and with it. */
    itemsCents: cents("items_cents").notNull(),
    totalCents: cents("total_cents").notNull(),
    /** active | late | ended */
    status: text("status").notNull().default("active"),
    paidCount: integer("paid_count").notNull().default(0),
    /** When the time they've paid for runs out, and the next payment is due. */
    paidUntil: tstz("paid_until"),
    /** It stops at the end of the time they've paid for. */
    stopping: boolean("stopping").notNull().default(false),
    endedAt: tstz("ended_at"),
    providerRef: text("provider_ref").notNull(),
    providerCustomerRef: text("provider_customer_ref"),
    providerAccount: text("provider_account"),
    /** The unpaid bill they were last written to about, so it's one email per bill. */
    toldBillRef: text("told_bill_ref"),
    /** The yearly payment they were last reminded of. */
    remindedFor: tstz("reminded_for"),
    checkedAt: tstz("checked_at").notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("outbound_subscriptions_ref_uq").on(t.providerRef), uniqueIndex("outbound_subscriptions_order_uq").on(t.orderId), index("outbound_subscriptions_org_idx").on(t.organizationId, t.status), index("outbound_subscriptions_check_idx").on(t.status, t.checkedAt), index("outbound_subscriptions_prospect_idx").on(t.prospectId)],
);

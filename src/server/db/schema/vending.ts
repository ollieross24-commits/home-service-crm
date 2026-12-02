import { boolean, date, doublePrecision, index, integer, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { bigint } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { customers } from "./crm";
import { invoices } from "./money";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const cents = (name: string) => bigint(name, { mode: "number" });

export const commissionType = pgEnum("host_commission_type", ["none", "percent_gross", "percent_net", "flat_monthly"]);
export const siteStatus = pgEnum("vending_site_status", ["prospect", "active", "removed"]);

/** A place machines live (gym, office, hotel…). The host is the business that lets you place machines there. */
export const vendingSites = pgTable(
  "vending_sites",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    /** The host as a customer record, so messaging, invoices and payouts tie together. */
    hostCustomerId: uuid("host_customer_id").references(() => customers.id, { onDelete: "set null" }),
    addressLine1: text("address_line1"),
    city: text("city"),
    province: text("province"),
    postalCode: text("postal_code"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    contactName: text("contact_name"),
    contactPhone: text("contact_phone"),
    contactEmail: text("contact_email"),
    accessNotes: text("access_notes"),
    status: siteStatus("status").notNull().default("active"),
    commissionType: commissionType("commission_type").notNull().default("none"),
    /** basis points for percentage types (1500 = 15%) */
    commissionBps: integer("commission_bps").notNull().default(0),
    flatMonthlyCents: cents("flat_monthly_cents").notNull().default(0),
    notes: text("notes"),
    ...timestamps(),
  },
  (t) => [index("vending_sites_org_idx").on(t.organizationId, t.name)],
);

export const machineKind = pgEnum("machine_kind", ["snack", "drink", "combo", "coffee", "fresh_food", "rental_kiosk", "other"]);
export const machineStatus = pgEnum("machine_status", ["in_storage", "deployed", "maintenance", "sold", "retired"]);

export const vendingMachines = pgTable(
  "vending_machines",
  {
    id: id(),
    organizationId: org(),
    siteId: uuid("site_id").references(() => vendingSites.id, { onDelete: "set null" }),
    code: text("code").notNull(), // e.g. VM-0001, printed on the QR sticker
    name: text("name").notNull(),
    kind: machineKind("kind").notNull().default("snack"),
    status: machineStatus("status").notNull().default("in_storage"),
    make: text("make"),
    model: text("model"),
    serial: text("serial"),
    /** Cashless reader / kiosk platform, e.g. "Nayax", "Cantaloupe". Sales from it are entered or imported as revenue reports. */
    paymentProvider: text("payment_provider"),
    /** Card reader serial or ID (Stripe Terminal "tmr_…", Nayax device ID…). Live card sales from it are booked to this machine. */
    readerId: text("reader_id"),
    /** Rental kiosks: number of rentable units (e.g. power banks) it holds. */
    rentalCapacity: integer("rental_capacity"),
    purchaseCostCents: cents("purchase_cost_cents"),
    purchasedOn: date("purchased_on"),
    installedOn: date("installed_on"),
    /** For the public QR page. */
    publicToken: text("public_token").notNull(),
    soldToCustomerId: uuid("sold_to_customer_id").references(() => customers.id, { onDelete: "set null" }),
    soldOn: date("sold_on"),
    salePriceCents: cents("sale_price_cents"),
    saleInvoiceId: uuid("sale_invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    notes: text("notes"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("vending_machines_org_code_uq").on(t.organizationId, t.code), uniqueIndex("vending_machines_token_uq").on(t.publicToken), uniqueIndex("vending_machines_reader_uq").on(t.organizationId, t.readerId), index("vending_machines_site_idx").on(t.siteId)],
);

export const vendingProducts = pgTable(
  "vending_products",
  {
    id: id(),
    organizationId: org(),
    name: text("name").notNull(),
    sku: text("sku"),
    category: text("category"),
    unitCostCents: cents("unit_cost_cents").notNull().default(0),
    defaultPriceCents: cents("default_price_cents").notNull().default(0),
    caseSize: integer("case_size").notNull().default(1),
    /** Restock alert when warehouse stock falls to this many units. */
    reorderPoint: integer("reorder_point").notNull().default(0),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [index("vending_products_org_idx").on(t.organizationId, t.name)],
);

/** Planogram: what goes in each slot of a machine. */
export const machineSlots = pgTable(
  "machine_slots",
  {
    id: id(),
    organizationId: org(),
    machineId: uuid("machine_id")
      .notNull()
      .references(() => vendingMachines.id, { onDelete: "cascade" }),
    code: text("code").notNull(), // A1, B4…
    productId: uuid("product_id").references(() => vendingProducts.id, { onDelete: "set null" }),
    capacity: integer("capacity").notNull().default(10),
    /** Units in the slot after the last visit. */
    currentLevel: integer("current_level").notNull().default(0),
    priceCents: cents("price_cents"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [uniqueIndex("machine_slots_machine_code_uq").on(t.machineId, t.code)],
);

export const stockMoveKind = pgEnum("stock_move_kind", ["purchase", "load", "unload", "spoilage", "adjustment"]);

/** Warehouse stock ledger; on-hand = sum(qty). Loading a machine is a negative move. */
export const stockMoves = pgTable(
  "stock_moves",
  {
    id: id(),
    organizationId: org(),
    productId: uuid("product_id")
      .notNull()
      .references(() => vendingProducts.id, { onDelete: "cascade" }),
    qty: integer("qty").notNull(),
    kind: stockMoveKind("kind").notNull(),
    unitCostCents: cents("unit_cost_cents"),
    machineId: uuid("machine_id").references(() => vendingMachines.id, { onDelete: "set null" }),
    visitId: uuid("visit_id"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("stock_moves_product_idx").on(t.organizationId, t.productId)],
);

/** A service/restock stop at a machine. */
export const machineVisits = pgTable(
  "machine_visits",
  {
    id: id(),
    organizationId: org(),
    machineId: uuid("machine_id")
      .notNull()
      .references(() => vendingMachines.id, { onDelete: "cascade" }),
    siteId: uuid("site_id"),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    visitedAt: tstz("visited_at").notNull().defaultNow(),
    /** Units sold since the previous visit, valued at slot prices (what the machine should have taken in). */
    expectedSalesCents: cents("expected_sales_cents").notNull().default(0),
    unitsSold: integer("units_sold").notNull().default(0),
    costOfSoldCents: cents("cost_of_sold_cents").notNull().default(0),
    cashCollectedCents: cents("cash_collected_cents").notNull().default(0),
    notes: text("notes"),
    routeStopId: uuid("route_stop_id"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("machine_visits_machine_idx").on(t.machineId, t.visitedAt)],
);

export const machineVisitLines = pgTable("machine_visit_lines", {
  id: id(),
  organizationId: org(),
  visitId: uuid("visit_id")
    .notNull()
    .references(() => machineVisits.id, { onDelete: "cascade" }),
  slotId: uuid("slot_id"),
  slotCode: text("slot_code").notNull(),
  productId: uuid("product_id"),
  previousLevel: integer("previous_level").notNull(),
  counted: integer("counted").notNull(),
  removed: integer("removed").notNull().default(0),
  added: integer("added").notNull().default(0),
  sold: integer("sold").notNull().default(0),
  priceCents: cents("price_cents").notNull().default(0),
  unitCostCents: cents("unit_cost_cents").notNull().default(0),
});

export const revenueChannel = pgEnum("machine_revenue_channel", ["cash", "card", "rental", "other"]);

/**
 * Money a machine took in over a period: cash counted at a visit, card/cashless deposits from the reader's
 * platform, or rental income from a kiosk platform. The site at the time is stored so host payouts stay right
 * after a machine moves.
 */
export const machineRevenue = pgTable(
  "machine_revenue",
  {
    id: id(),
    organizationId: org(),
    machineId: uuid("machine_id")
      .notNull()
      .references(() => vendingMachines.id, { onDelete: "cascade" }),
    siteId: uuid("site_id"),
    channel: revenueChannel("channel").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    grossCents: cents("gross_cents").notNull(),
    feesCents: cents("fees_cents").notNull().default(0),
    transactions: integer("transactions"),
    /** Rental kiosks: units not returned in the period. */
    unitsLost: integer("units_lost"),
    visitId: uuid("visit_id"),
    source: text("source").notNull().default("manual"),
    /** The card processor's ID for a live sale, so a resent webhook never books it twice. */
    externalRef: text("external_ref"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("machine_revenue_machine_idx").on(t.organizationId, t.machineId, t.periodEnd), index("machine_revenue_site_idx").on(t.siteId, t.periodEnd), uniqueIndex("machine_revenue_ext_uq").on(t.organizationId, t.source, t.externalRef)],
);

export const reportKind = pgEnum("machine_report_kind", ["out_of_stock", "lost_money", "not_working", "card_reader", "damaged", "rental_issue", "request", "other"]);

/** Issues reported by the public through a machine's QR code. */
export const machineReports = pgTable(
  "machine_reports",
  {
    id: id(),
    organizationId: org(),
    machineId: uuid("machine_id")
      .notNull()
      .references(() => vendingMachines.id, { onDelete: "cascade" }),
    kind: reportKind("kind").notNull(),
    productId: uuid("product_id").references(() => vendingProducts.id, { onDelete: "set null" }),
    slotCode: text("slot_code"),
    message: text("message"),
    contactName: text("contact_name"),
    contactPhone: text("contact_phone"),
    contactEmail: text("contact_email"),
    refundRequested: boolean("refund_requested").notNull().default(false),
    amountCents: cents("amount_cents"),
    status: text("status").notNull().default("open"), // open | resolved
    resolution: text("resolution"),
    resolvedBy: uuid("resolved_by").references(() => user.id, { onDelete: "set null" }),
    resolvedAt: tstz("resolved_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("machine_reports_org_status_idx").on(t.organizationId, t.status, t.createdAt)],
);

export const routeStatus = pgEnum("vending_route_status", ["planned", "in_progress", "done"]);

export const vendingRoutes = pgTable("vending_routes", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  date: date("date").notNull(),
  assignedTo: uuid("assigned_to").references(() => user.id, { onDelete: "set null" }),
  status: routeStatus("status").notNull().default("planned"),
  notes: text("notes"),
  createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
  ...timestamps(),
});

export const routeStops = pgTable(
  "vending_route_stops",
  {
    id: id(),
    organizationId: org(),
    routeId: uuid("route_id")
      .notNull()
      .references(() => vendingRoutes.id, { onDelete: "cascade" }),
    machineId: uuid("machine_id")
      .notNull()
      .references(() => vendingMachines.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    visitId: uuid("visit_id"),
  },
  (t) => [uniqueIndex("vending_route_stops_uq").on(t.routeId, t.machineId)],
);

export const payoutStatus = pgEnum("host_payout_status", ["draft", "approved", "paid", "void"]);

/** What a host is owed for a period, with the figures it was calculated from. */
export const hostPayouts = pgTable(
  "host_payouts",
  {
    id: id(),
    organizationId: org(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => vendingSites.id, { onDelete: "cascade" }),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    grossCents: cents("gross_cents").notNull(),
    feesCents: cents("fees_cents").notNull().default(0),
    productCostCents: cents("product_cost_cents").notNull().default(0),
    taxCents: cents("tax_cents").notNull().default(0),
    netCents: cents("net_cents").notNull(),
    commissionType: commissionType("commission_type").notNull(),
    commissionBps: integer("commission_bps").notNull().default(0),
    amountCents: cents("amount_cents").notNull(),
    status: payoutStatus("status").notNull().default("draft"),
    paidOn: date("paid_on"),
    method: text("method"),
    reference: text("reference"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("host_payouts_site_idx").on(t.organizationId, t.siteId, t.periodEnd)],
);

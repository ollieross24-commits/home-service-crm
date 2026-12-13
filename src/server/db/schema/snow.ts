import { boolean, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_helpers";
import { organizations } from "./core";
import { addresses, customers } from "./crm";

/** A property whose walkways are cleared after a storm. The customer is the person billed; the address is the walk. */
export const snowClients = pgTable(
  "snow_clients",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    addressId: uuid("address_id").references(() => addresses.id, { onDelete: "set null" }),
    /** per_visit: billed for each clearing. seasonal: one fee for the winter; each visit is $0. */
    contract: text("contract").notNull().default("per_visit"),
    /** Per-visit price, or the seasonal fee, in cents. */
    priceCents: integer("price_cents").notNull().default(0),
    /** What to clear and any extras: "Front walk, 3 steps, side path. Salt the steps." */
    what: text("what"),
    /** How long one visit takes. Sets the slots when a storm run is planned. */
    minutes: integer("minutes").notNull().default(20),
    /** The winter the seasonal fee was last billed for, like "2026-27". */
    billedSeason: text("billed_season"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [index("snow_clients_org_idx").on(t.organizationId, t.active), index("snow_clients_customer_idx").on(t.customerId)],
);

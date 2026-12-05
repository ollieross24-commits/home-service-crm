import { index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps } from "./_helpers";
import { organizations } from "./core";
import { customers } from "./crm";

/** A customer's vehicle, with the size that sets its detailing price. */
export const customerVehicles = pgTable(
  "customer_vehicles",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    year: integer("year"),
    make: text("make"),
    model: text("model"),
    color: text("color"),
    plate: text("plate"),
    /** car | small_suv | large_suv | oversize */
    size: text("size").notNull().default("car"),
    notes: text("notes"),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("customer_vehicles_customer_idx").on(t.organizationId, t.customerId)],
);

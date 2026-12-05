import { boolean, date, index, jsonb, pgTable, smallint, text, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps } from "./_helpers";
import { organizations } from "./core";
import type { PickupException, ZoneShape } from "@/lib/bins";

/**
 * A garbage pickup area: an outline (drawn or imported from the city), or a list of streets, with its pickup day or
 * the explicit dates from a city calendar. Customers are placed in a zone by their address.
 */
export const binPickupZones = pgTable(
  "bin_pickup_zones",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** 0 = Sunday … 6 = Saturday; null when the zone runs on explicit dates. */
    weekday: smallint("weekday"),
    everyOtherWeek: boolean("every_other_week").notNull().default(false),
    /** A known pickup date, so every-other-week zones know which week is on. */
    anchorDate: date("anchor_date"),
    shape: jsonb("shape").$type<ZoneShape | null>(),
    streets: jsonb("streets").$type<string[] | null>(),
    dates: jsonb("dates").$type<string[]>().notNull().default([]),
    exceptions: jsonb("exceptions").$type<PickupException[]>().notNull().default([]),
    color: text("color").notNull().default("#16a34a"),
    /** drawn | geojson | csv | ics */
    source: text("source").notNull().default("drawn"),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("bin_pickup_zones_org_idx").on(t.organizationId)],
);

import { doublePrecision, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, softDelete, timestamps } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { addresses, customers, leads } from "./crm";
import { estimates, files } from "./ops";
import type { LightingQuote, Run } from "@/lib/lighting";
import type { MockupDesign } from "@/lib/mockup";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** A roofline measured on the satellite map (or entered by hand): the runs of lights and what they cost. */
export const lightMeasurements = pgTable(
  "light_measurements",
  {
    id: id(),
    organizationId: org(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    addressId: uuid("address_id").references(() => addresses.id, { onDelete: "set null" }),
    /** Where the map opens, and the address shown on the measurement. */
    label: text("label").notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    /** seasonal | permanent */
    product: text("product").notNull().default("seasonal"),
    storeys: integer("storeys").notNull().default(1),
    runs: jsonb("runs").$type<Run[]>().notNull().default([]),
    /** The priced result when last saved (prices can change later; the quote keeps what was offered). */
    quote: jsonb("quote").$type<LightingQuote | null>(),
    /** Imagery used, for the record: esri | street (no satellite) */
    imagery: text("imagery").notNull().default("esri"),
    estimateId: uuid("estimate_id").references(() => estimates.id, { onDelete: "set null" }),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("light_measurements_org_idx").on(t.organizationId, t.createdAt), index("light_measurements_customer_idx").on(t.customerId)],
);

/** Lights drawn on a photo of the house, so the customer sees the result before saying yes. */
export const lightMockups = pgTable(
  "light_mockups",
  {
    id: id(),
    organizationId: org(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    photoFileId: uuid("photo_file_id").references(() => files.id, { onDelete: "set null" }),
    /** The rendered picture (photo + lights), refreshed on every save. */
    imageFileId: uuid("image_file_id").references(() => files.id, { onDelete: "set null" }),
    design: jsonb("design").$type<MockupDesign>().notNull(),
    /** The quote it's shown on, to the customer. */
    estimateId: uuid("estimate_id").references(() => estimates.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index("light_mockups_org_idx").on(t.organizationId, t.createdAt), index("light_mockups_estimate_idx").on(t.estimateId)],
);

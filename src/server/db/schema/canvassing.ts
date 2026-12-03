import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps, tstz } from "./_helpers";
import { organizations } from "./core";
import { user } from "./auth";
import { customers, leads } from "./crm";

const org = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** Door outcomes, editable per business (Not home, Not interested, Interested, Sold…). */
export const canvassStatuses = pgTable(
  "canvass_statuses",
  {
    id: id(),
    organizationId: org(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    color: text("color").notNull(),
    /** Counts as a conversation (someone answered). */
    contact: boolean("contact").notNull().default(false),
    /** Counts as a sale for leaderboards. */
    sale: boolean("sale").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [uniqueIndex("canvass_statuses_org_key_uq").on(t.organizationId, t.key)],
);

export const territories = pgTable("territories", {
  id: id(),
  organizationId: org(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#0ea5e9"),
  /** Polygon as [lat, lng] points. */
  polygon: jsonb("polygon").$type<[number, number][]>().notNull(),
  assignedTo: uuid("assigned_to").references(() => user.id, { onDelete: "set null" }),
  /** Last time doors were knocked inside it. Drives the colour: under 3 months red, 3 to 4 amber, then green. */
  lastWorkedAt: tstz("last_worked_at"),
  ...timestamps(),
});

/** One door. Its current status is the latest visit's. */
export const canvassPins = pgTable(
  "canvass_pins",
  {
    id: id(),
    organizationId: org(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    address: text("address"),
    statusId: uuid("status_id").references(() => canvassStatuses.id, { onDelete: "set null" }),
    note: text("note"),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    visitCount: integer("visit_count").notNull().default(0),
    lastVisitedAt: tstz("last_visited_at"),
    lastVisitedBy: uuid("last_visited_by").references(() => user.id, { onDelete: "set null" }),
    /** When someone should knock again ("come back Thursday at 5"). Cleared by the next visit. */
    revisitAt: tstz("revisit_at"),
    /** Who goes back, and gets the reminder. */
    revisitBy: uuid("revisit_by").references(() => user.id, { onDelete: "set null" }),
    /** day_before | morning */
    revisitRemind: text("revisit_remind").notNull().default("day_before"),
    revisitRemindedAt: tstz("revisit_reminded_at"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [index("canvass_pins_org_geo_idx").on(t.organizationId, t.lat, t.lng), index("canvass_pins_revisit_idx").on(t.organizationId, t.revisitAt)],
);

export const canvassVisits = pgTable(
  "canvass_visits",
  {
    id: id(),
    organizationId: org(),
    pinId: uuid("pin_id")
      .notNull()
      .references(() => canvassPins.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    statusId: uuid("status_id").references(() => canvassStatuses.id, { onDelete: "set null" }),
    note: text("note"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("canvass_visits_org_user_idx").on(t.organizationId, t.userId, t.createdAt), index("canvass_visits_pin_idx").on(t.pinId, t.createdAt)],
);

/** Last known position per person, shared only while they have the app open (owner decision D9). */
export const teamLocations = pgTable(
  "team_locations",
  {
    organizationId: org(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    accuracy: doublePrecision("accuracy"),
    recordedAt: tstz("recorded_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("team_locations_org_user_uq").on(t.organizationId, t.userId)],
);

/**
 * A rep's knocking session: from "Start knocking" to "Stop". Doors, talks and sales are counted from their visits in
 * that window; the path is where their phone was, about once a minute.
 */
export const knockSessions = pgTable(
  "knock_sessions",
  {
    id: id(),
    organizationId: org(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    startedAt: tstz("started_at").notNull().defaultNow(),
    endedAt: tstz("ended_at"),
    /** How long they meant to knock, for the "time left" clock. Null means no set end. */
    plannedMinutes: integer("planned_minutes"),
    territoryId: uuid("territory_id").references(() => territories.id, { onDelete: "set null" }),
    path: jsonb("path").$type<[number, number, number][]>().notNull().default([]),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("knock_sessions_org_user_idx").on(t.organizationId, t.userId, t.startedAt)],
);

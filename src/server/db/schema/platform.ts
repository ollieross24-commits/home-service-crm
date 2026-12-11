// Squall's own staff and their actions. System tables: only the server (systemDb) reads or writes them.
import { date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "./_helpers";
import { sql } from "drizzle-orm";
import { user } from "./auth";

export const PLATFORM_ROLES = ["owner", "admin", "support", "viewer"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const platformStaff = pgTable("platform_staff", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  role: text("role").$type<PlatformRole>().notNull(),
  addedBy: uuid("added_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const platformAudit = pgTable(
  "platform_audit",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    actorUserId: uuid("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    targetName: text("target_name"),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("platform_audit_created_idx").on(t.createdAt)],
);

/** Squall's monthly recurring revenue, saved once a day so the admin console can chart how it moves. */
export const platformMrrSnapshots = pgTable("platform_mrr_snapshots", {
  day: date("day").primaryKey(),
  mrrCents: integer("mrr_cents").notNull(),
  paying: integer("paying").notNull(),
  trialing: integer("trialing").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Platform-wide usage counters (not per business), e.g. satellite map views per month, so free allowances of
 * outside services are never exceeded. Only the server (owner role) reads and writes it.
 */
export const platformUsage = pgTable(
  "platform_usage",
  {
    key: text("key").notNull(),
    /** yyyy-mm */
    period: text("period").notNull(),
    count: integer("count").notNull().default(0),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.key, t.period] })],
);

/**
 * Weather forecasts from MET Norway, one row per 0.1° cell (about 11 km), shared by every business in it. Holds
 * no business or address data, only the rounded cell. Only the server (owner role) reads and writes it.
 */
export const weatherForecasts = pgTable("weather_forecasts", {
  /** "46.2,-63.1" */
  cell: text("cell").primaryKey(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  points: jsonb("points").$type<import("@/lib/weather").WxPoint[]>(),
  /** When the forecast in `points` was downloaded. */
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  /** Don't ask MET again before this (their Expires header, or a short back-off after a failure). */
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** MET's Last-Modified, sent back as If-Modified-Since so an unchanged forecast costs nothing. */
  lastModified: text("last_modified"),
  ...timestamps(),
});

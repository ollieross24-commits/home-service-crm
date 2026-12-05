import "server-only";
import { z } from "zod";
import { and, asc, eq, gte, inArray, isNull, min } from "drizzle-orm";
import { addresses, binPickupZones, customers, jobs, organizations } from "@/server/db/schema";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound } from "../_core/errors";
import { todayIso } from "@/lib/dates";
import { addDays, cleanDateFor, nextPickup, parseScheduleFile, pickupDates, zoneFor, type PickupZoneRule } from "@/lib/bins";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-25");
const latLng = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);

export const zoneInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name the area").max(120),
  weekday: z.coerce.number().int().min(0).max(6).nullable(),
  everyOtherWeek: z.boolean().default(false),
  anchorDate: isoDate.nullable().optional(),
  shape: z.array(z.array(latLng).min(3).max(2000)).max(50).nullable().optional(),
  streets: z.array(z.string().trim().min(1).max(120)).max(2000).nullable().optional(),
  dates: z.array(isoDate).max(400).default([]),
  exceptions: z.array(z.object({ date: isoDate, movedTo: isoDate.nullable() })).max(100).default([]),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default("#16a34a"),
});

const COLORS = ["#16a34a", "#2563eb", "#d97706", "#9333ea", "#dc2626", "#0891b2", "#db2777", "#65a30d"];

export async function listZones(actor: Actor) {
  return query(actor, "calendar.view", (tx) =>
    tx.select().from(binPickupZones).where(and(eq(binPickupZones.organizationId, actor.organizationId), isNull(binPickupZones.deletedAt))).orderBy(asc(binPickupZones.weekday), asc(binPickupZones.name)),
  );
}

export const saveZone = defineCommand({
  name: "bins.saveZone",
  permission: "settings.manage",
  input: zoneInput,
  run: async ({ tx, actor }, input) => {
    if (input.weekday == null && !input.dates.length) throw invalid("Pick the pickup day", { weekday: ["Pick the pickup day"] });
    if (input.everyOtherWeek && !input.anchorDate) throw invalid("Enter one pickup date so we know which week is on", { anchorDate: ["Enter a date the truck came"] });
    const values = {
      name: input.name,
      weekday: input.weekday,
      everyOtherWeek: input.everyOtherWeek,
      anchorDate: input.anchorDate ?? null,
      shape: input.shape?.length ? input.shape : null,
      streets: input.streets?.length ? input.streets : null,
      dates: input.dates,
      exceptions: input.exceptions,
      color: input.color,
    };
    if (input.id) {
      const [z] = await tx.update(binPickupZones).set(values).where(and(eq(binPickupZones.id, input.id), eq(binPickupZones.organizationId, actor.organizationId), isNull(binPickupZones.deletedAt))).returning({ id: binPickupZones.id });
      if (!z) throw notFound("Pickup area");
      return { id: z.id };
    }
    const [z] = await tx.insert(binPickupZones).values({ ...values, organizationId: actor.organizationId }).returning({ id: binPickupZones.id });
    return { id: z.id };
  },
});

export const deleteZone = defineCommand({
  name: "bins.deleteZone",
  permission: "settings.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    const [z] = await tx.update(binPickupZones).set({ deletedAt: new Date() }).where(and(eq(binPickupZones.id, id), eq(binPickupZones.organizationId, actor.organizationId), isNull(binPickupZones.deletedAt))).returning({ id: binPickupZones.id });
    if (!z) throw notFound("Pickup area");
  },
});

/** Imports a city's schedule file (GeoJSON outlines, a street list, or a calendar) as pickup areas. */
export const importZones = defineCommand({
  name: "bins.importZones",
  permission: "settings.manage",
  input: z.object({ fileName: z.string().min(1).max(200), text: z.string().min(1).max(15_000_000), replace: z.boolean().default(false) }),
  run: async ({ tx, actor }, input) => {
    let parsed;
    try {
      parsed = parseScheduleFile(input.fileName, input.text);
    } catch (e) {
      throw invalid((e as Error).message);
    }
    if (!parsed.zones.length) throw invalid("No pickup areas found in that file.");
    if (parsed.zones.length > 300) throw invalid("That file has more than 300 areas. Trim it to your service area first.");
    if (input.replace) await tx.update(binPickupZones).set({ deletedAt: new Date() }).where(and(eq(binPickupZones.organizationId, actor.organizationId), isNull(binPickupZones.deletedAt)));
    const source = input.fileName.toLowerCase().endsWith(".ics") ? "ics" : input.fileName.toLowerCase().endsWith(".csv") ? "csv" : "geojson";
    await tx.insert(binPickupZones).values(
      parsed.zones.map((z, i) => ({
        organizationId: actor.organizationId,
        name: z.name,
        weekday: z.weekday,
        everyOtherWeek: z.everyOtherWeek,
        // Every-other-week zones need a known date; until one is set, treat them as weekly so nothing is missed.
        shape: z.shape,
        streets: z.streets,
        dates: z.dates,
        color: COLORS[i % COLORS.length],
        source,
      })),
    );
    return { added: parsed.zones.length, skipped: parsed.skipped, note: parsed.note };
  },
});

export const saveBinSettings = defineCommand({
  name: "bins.saveSettings",
  permission: "settings.manage",
  input: z.object({ cleanOffsetDays: z.coerce.number().int().min(0).max(3) }),
  run: async ({ tx, actor }, input) => {
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx.update(organizations).set({ settings: { ...(o?.settings ?? {}), bins: { ...o?.settings.bins, cleanOffsetDays: input.cleanOffsetDays } } }).where(eq(organizations.id, actor.organizationId));
  },
});

const rule = (z: typeof binPickupZones.$inferSelect): PickupZoneRule => ({
  weekday: z.weekday,
  everyOtherWeek: z.everyOtherWeek,
  anchorDate: z.anchorDate,
  dates: z.dates,
  exceptions: z.exceptions,
});

export type BinStop = {
  customerId: string;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  zoneId: string;
  pickup: string;
  clean: string;
  /** Next job already booked for this customer from today on. */
  bookedOn: string | null;
};

/**
 * Every customer inside a pickup area with their next pickup and the day to clean after it, plus the coming pickup
 * days per area. Customers outside every area are only counted.
 */
export async function binSchedule(actor: Actor, opts: { days?: number } = {}) {
  const days = opts.days ?? 14;
  return query(actor, "calendar.view", async (tx) => {
    const today = todayIso(actor.timezone);
    const [[org], zones, addrs] = await Promise.all([
      tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId)),
      tx.select().from(binPickupZones).where(and(eq(binPickupZones.organizationId, actor.organizationId), isNull(binPickupZones.deletedAt))),
      tx
        .select({ customerId: customers.id, name: customers.displayName, line1: addresses.line1, city: addresses.city, lat: addresses.lat, lng: addresses.lng, isPrimary: addresses.isPrimary })
        .from(customers)
        .innerJoin(addresses, and(eq(addresses.customerId, customers.id), isNull(addresses.deletedAt)))
        .where(and(eq(customers.organizationId, actor.organizationId), isNull(customers.archivedAt), isNull(customers.mergedIntoId)))
        .orderBy(asc(customers.displayName)),
    ]);
    const offset = org?.settings.bins?.cleanOffsetDays ?? 0;
    const match = zones.map((z) => ({ id: z.id, shape: z.shape, streets: z.streets }));
    const byId = new Map(zones.map((z) => [z.id, z]));
    // One stop per customer: the primary address, else the first.
    const seen = new Set<string>();
    const stops: BinStop[] = [];
    let outside = 0;
    for (const a of [...addrs].sort((x, y) => Number(y.isPrimary) - Number(x.isPrimary))) {
      if (seen.has(a.customerId)) continue;
      seen.add(a.customerId);
      const zoneId = zones.length ? zoneFor(a, match) : null;
      const pickup = zoneId ? nextPickup(rule(byId.get(zoneId)!), addDays(today, -offset)) : null;
      if (!zoneId || !pickup) {
        outside++;
        continue;
      }
      stops.push({ customerId: a.customerId, name: a.name, address: [a.line1, a.city].filter(Boolean).join(", "), lat: a.lat, lng: a.lng, zoneId, pickup, clean: cleanDateFor(pickup, offset), bookedOn: null });
    }
    if (stops.length) {
      const booked = await tx
        .select({ customerId: jobs.customerId, next: min(jobs.startsAt) })
        .from(jobs)
        .where(and(eq(jobs.organizationId, actor.organizationId), inArray(jobs.customerId, stops.map((s) => s.customerId)), gte(jobs.startsAt, new Date(`${today}T00:00:00Z`)), inArray(jobs.status, ["scheduled", "en_route", "started"])))
        .groupBy(jobs.customerId);
      const m = new Map(booked.map((b) => [b.customerId, b.next]));
      for (const s of stops) {
        const n = m.get(s.customerId);
        s.bookedOn = n ? new Date(n).toISOString().slice(0, 10) : null;
      }
    }
    stops.sort((a, b) => a.clean.localeCompare(b.clean) || a.address.localeCompare(b.address));
    const calendar = zones.map((z) => ({ id: z.id, name: z.name, color: z.color, pickups: pickupDates(rule(z), today, days) }));
    return { today, offset, zones, stops, outside, calendar };
  });
}

export async function binSettings(actor: Actor) {
  return query(actor, null, async (tx) => {
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    return { cleanOffsetDays: o?.settings.bins?.cleanOffsetDays ?? 0 };
  });
}

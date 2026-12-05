/**
 * Garbage pickup schedules for bin cleaning routes. Bins are cleaned right after the truck empties them, so every
 * customer's clean date follows their area's pickup day.
 *
 * A pickup zone is an area (a drawn or imported outline, or a list of street names) with a weekly or every-other-week
 * pickup day, or an explicit list of pickup dates (from a city's calendar file). Holiday moves are kept as exceptions.
 */
import { parseCsv } from "./csv";

export type LatLng = [number, number];
/** One or more outlines; each is a closed ring of points. */
export type ZoneShape = LatLng[][];
export type PickupException = { date: string; movedTo: string | null };

export type PickupZoneRule = {
  /** 0 = Sunday … 6 = Saturday. Null when the zone runs on explicit dates. */
  weekday: number | null;
  everyOtherWeek: boolean;
  /** A known pickup date, for every-other-week zones (which week is "on"). yyyy-mm-dd */
  anchorDate: string | null;
  /** Explicit pickup dates (yyyy-mm-dd), e.g. imported from a calendar file. */
  dates: string[];
  exceptions: PickupException[];
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Reads a day name in the ways city data writes it: "Monday", "MON", "Mon.", "Tues", "Thur", "Week A Wednesday". */
export function parseWeekday(v: unknown): number | null {
  if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 6) return v;
  if (typeof v !== "string") return null;
  const s = v.toLowerCase();
  const keys = [["sun"], ["mon"], ["tue"], ["wed"], ["thu"], ["fri"], ["sat"]];
  const hits = keys.map((k, i) => (new RegExp(`\\b${k[0]}`).test(s) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0] : null;
}

// ---------- dates (plain yyyy-mm-dd, no time zones) ----------

const toDate = (iso: string) => new Date(`${iso}T12:00:00Z`);
const toIso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => toIso(new Date(toDate(iso).getTime() + n * 86_400_000));
const dayDiff = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);
export const weekdayOf = (iso: string) => toDate(iso).getUTCDay();

/** Regular pickup dates (before holiday moves) on or after `from`, up to `days` ahead. */
function regularDates(rule: PickupZoneRule, from: string, days: number): string[] {
  if (rule.dates.length) return rule.dates.filter((d) => d >= from && dayDiff(from, d) <= days).sort();
  if (rule.weekday == null) return [];
  const out: string[] = [];
  let d = addDays(from, (rule.weekday - weekdayOf(from) + 7) % 7);
  while (dayDiff(from, d) <= days) {
    const on = !rule.everyOtherWeek || !rule.anchorDate || Math.abs(Math.round(dayDiff(rule.anchorDate, d) / 7)) % 2 === 0;
    if (on) out.push(d);
    d = addDays(d, 7);
  }
  return out;
}

/** Pickup dates with holiday moves and cancellations applied, on or after `from`. */
export function pickupDates(rule: PickupZoneRule, from: string, days = 60): string[] {
  const moved = new Map(rule.exceptions.map((e) => [e.date, e.movedTo]));
  // Look back a week too, so a pickup moved later into the window is kept.
  const out = regularDates(rule, addDays(from, -7), days + 7)
    .map((d) => (moved.has(d) ? moved.get(d)! : d))
    .filter((d): d is string => !!d && d >= from && dayDiff(from, d) <= days);
  return [...new Set(out)].sort();
}

export const nextPickup = (rule: PickupZoneRule, from: string) => pickupDates(rule, from, 60)[0] ?? null;

/** The clean date for a pickup: the same day (after the truck) or a set number of days later. */
export const cleanDateFor = (pickup: string, offsetDays: number) => addDays(pickup, offsetDays);

// ---------- which zone an address is in ----------

/** Ray casting; the earth is flat enough at town scale. */
export function pointInRing(p: LatLng, ring: readonly LatLng[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    if (yi > p[0] !== yj > p[0] && p[1] < ((xj - xi) * (p[0] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const pointInShape = (p: LatLng, shape: ZoneShape) => shape.some((ring) => ring.length >= 3 && pointInRing(p, ring));

/** "123 Main St." → "main st", "12 North Main Street" → "north main st", for matching street lists. */
export function streetKey(line1: string) {
  return line1
    .toLowerCase()
    .replace(/^[\d\s\-/a-z]*?\d+[a-z]?\s+/, "")
    .replace(/[.,#]/g, " ")
    .replace(/\b(street)\b/g, "st")
    .replace(/\b(avenue)\b/g, "ave")
    .replace(/\b(road)\b/g, "rd")
    .replace(/\b(drive)\b/g, "dr")
    .replace(/\b(crescent)\b/g, "cres")
    .replace(/\b(court)\b/g, "ct")
    .replace(/\b(lane)\b/g, "ln")
    .replace(/\b(boulevard)\b/g, "blvd")
    .replace(/\s+/g, " ")
    .trim();
}

export type ZoneForMatch = { id: string; shape: ZoneShape | null; streets: string[] | null };

/** The zone an address belongs to: inside an outline first, then a street-name match. */
export function zoneFor(addr: { lat: number | null; lng: number | null; line1: string | null }, zones: readonly ZoneForMatch[]) {
  if (addr.lat != null && addr.lng != null) {
    const z = zones.find((z) => z.shape && pointInShape([addr.lat!, addr.lng!], z.shape));
    if (z) return z.id;
  }
  if (addr.line1) {
    const key = streetKey(addr.line1);
    const z = zones.find((z) => z.streets?.some((s) => streetKey(`1 ${s}`) === key));
    if (z) return z.id;
  }
  return null;
}

// ---------- importing a city's schedule ----------

export type ImportedZone = {
  name: string;
  weekday: number | null;
  everyOtherWeek: boolean;
  shape: ZoneShape | null;
  streets: string[] | null;
  dates: string[];
};

export type ImportResult = { zones: ImportedZone[]; skipped: number; note: string };

const DAY_FIELDS = /day|collect|pickup|pick_up|garbage|schedule|route|zone/i;
const NAME_FIELDS = /^(name|zone|zone_name|route|route_name|area|district|label|title)$/i;

/** GeoJSON outlines from a city's open data: one zone per polygon, with the pickup day read from its properties. */
export function parseGeoJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid GeoJSON.");
  }
  const features: { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }[] =
    (data as { type?: string }).type === "FeatureCollection" ? ((data as { features?: [] }).features ?? []) : (data as { type?: string }).type === "Feature" ? [data as never] : [];
  if (!features.length) throw new Error("No areas found in that file. Upload a GeoJSON FeatureCollection of polygons.");
  const zones: ImportedZone[] = [];
  let skipped = 0;
  features.forEach((f, i) => {
    const g = f.geometry;
    const polys: number[][][][] = g?.type === "Polygon" ? [g.coordinates as number[][][]] : g?.type === "MultiPolygon" ? (g.coordinates as number[][][][]) : [];
    // GeoJSON is [lng, lat]; outer rings only (holes are rare in pickup zones).
    const shape: ZoneShape = polys.map((p) => (p[0] ?? []).map(([lng, lat]) => [lat, lng] as LatLng)).filter((r) => r.length >= 3);
    if (!shape.length) return void skipped++;
    const props = f.properties ?? {};
    let weekday: number | null = null;
    let everyOtherWeek = false;
    for (const [k, v] of Object.entries(props)) {
      if (weekday == null && DAY_FIELDS.test(k)) weekday = parseWeekday(v);
      if (typeof v === "string" && /bi-?weekly|every other|alternat|week [ab12]\b/i.test(v)) everyOtherWeek = true;
    }
    if (weekday == null) for (const v of Object.values(props)) if (weekday == null) weekday = parseWeekday(v);
    const nameKey = Object.keys(props).find((k) => NAME_FIELDS.test(k));
    const name = String((nameKey && props[nameKey]) || (weekday != null ? `${WEEKDAYS[weekday]} pickup` : `Area ${i + 1}`)).slice(0, 120);
    zones.push({ name, weekday, everyOtherWeek, shape, streets: null, dates: [] });
  });
  const missing = zones.filter((z) => z.weekday == null).length;
  return { zones: mergeByName(zones), skipped, note: missing ? `${missing} area(s) had no pickup day in the file. Set it by hand.` : "" };
}

/** A spreadsheet of streets and their pickup day: columns like "Street" and "Day" (extra columns are ignored). */
export function parseStreetCsv(text: string): ImportResult {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (rows.length < 2) throw new Error("The spreadsheet needs a header row and at least one street.");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const streetCol = head.findIndex((h) => /street|road|address|name/.test(h));
  const dayCol = head.findIndex((h, i) => i !== streetCol && DAY_FIELDS.test(h));
  const zoneCol = head.findIndex((h, i) => i !== streetCol && i !== dayCol && /zone|area|route/.test(h));
  if (streetCol < 0 || dayCol < 0) throw new Error('Columns not found. Name them "Street" and "Day".');
  const byKey = new Map<string, ImportedZone>();
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const street = (r[streetCol] ?? "").trim();
    const weekday = parseWeekday(r[dayCol]);
    if (!street || weekday == null) {
      skipped++;
      continue;
    }
    const everyOtherWeek = /bi-?weekly|every other|alternat|week [ab12]\b/i.test(r[dayCol] ?? "");
    const name = (zoneCol >= 0 && r[zoneCol]?.trim()) || `${WEEKDAYS[weekday]}${everyOtherWeek ? " (every other week)" : ""} pickup`;
    const key = `${name}|${weekday}|${everyOtherWeek}`;
    const z = byKey.get(key) ?? { name, weekday, everyOtherWeek, shape: null, streets: [], dates: [] };
    if (!z.streets!.includes(street)) z.streets!.push(street);
    byKey.set(key, z);
  }
  return { zones: [...byKey.values()], skipped, note: "" };
}

/** A city's calendar file (.ics): the pickup dates for one area. Events that aren't garbage or recycling are skipped. */
export function parseIcs(text: string, name = "Imported calendar"): ImportResult {
  const unfolded = text.replace(/\r?\n[ \t]/g, "");
  const events = unfolded.split(/BEGIN:VEVENT/).slice(1);
  if (!events.length) throw new Error("No events found in that calendar file.");
  const dates = new Set<string>();
  let skipped = 0;
  for (const e of events) {
    const summary = /\nSUMMARY[^:]*:(.*)/.exec(`\n${e}`)?.[1] ?? "";
    const start = /\nDTSTART[^:]*:(\d{4})(\d{2})(\d{2})/.exec(`\n${e}`);
    if (!start || (summary && !/garbage|trash|waste|refuse|recycl|compost|organics|green|bin|collection|pickup/i.test(summary))) {
      skipped++;
      continue;
    }
    dates.add(`${start[1]}-${start[2]}-${start[3]}`);
  }
  if (!dates.size) throw new Error("No garbage or recycling pickups found in that calendar file.");
  return { zones: [{ name, weekday: null, everyOtherWeek: false, shape: null, streets: null, dates: [...dates].sort() }], skipped, note: "" };
}

/** Several polygons with the same name and day become one zone. */
function mergeByName(zones: ImportedZone[]) {
  const m = new Map<string, ImportedZone>();
  for (const z of zones) {
    const k = `${z.name}|${z.weekday}|${z.everyOtherWeek}`;
    const cur = m.get(k);
    if (cur) cur.shape = [...(cur.shape ?? []), ...(z.shape ?? [])];
    else m.set(k, { ...z });
  }
  return [...m.values()];
}

export function parseScheduleFile(fileName: string, text: string): ImportResult {
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "ics") return parseIcs(text, fileName.replace(/\.ics$/i, "").slice(0, 120) || "Imported calendar");
  if (ext === "csv" || ext === "txt") return parseStreetCsv(text);
  if (ext === "geojson" || ext === "json") return parseGeoJson(text);
  throw new Error("Upload a .geojson, .csv or .ics file.");
}

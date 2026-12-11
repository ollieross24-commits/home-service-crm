/**
 * Filling the gaps in routes already booked: customers due for service whose house is on or near a route someone
 * is already driving, each placed in a free slot on that route where the drive barely changes. Pure, so the Due
 * for service page, the route planner and the tests share it. It only suggests times; nothing is booked or sent.
 */
import { haversineKm, ROAD_FACTOR, type LatLng } from "./route-plan";
import { localMs } from "./weather";
import type { SlotWeather } from "./weather-plan";

/** A booked job on a route, with its map pin. Times are UTC ms. */
export type GapStop = LatLng & { id: string; s: number; e: number };

/** One person's booked day, or the day's jobs nobody is assigned to (person null). */
export type GapRoute = {
  day: string;
  personId: string | null;
  /** Opening hours that day, in minutes after local midnight. */
  open: number;
  close: number;
  /** The route's jobs that have a map pin. */
  stops: readonly GapStop[];
  /**
   * Every job that takes up the route's time that day, with or without a pin. For unassigned jobs that's every job
   * booked that day, measured against the business's capacity.
   */
  busy: readonly { s: number; e: number }[];
  /** How many jobs can overlap on the route: 1 for a person, the business's capacity for unassigned jobs. */
  capacity: number;
};

/** A customer due for service, at the address their next visit would be at. */
export type GapCustomer = LatLng & {
  id: string;
  /** How long their visit usually takes. */
  minutes: number;
  /** Who did their last visit. Their route wins when it's about as good. */
  people: readonly string[];
};

export type GapFit = {
  customerId: string;
  day: string;
  personId: string | null;
  /** Suggested start, UTC ms. */
  start: number;
  minutes: number;
  weather: SlotWeather;
  /** Extra driving to visit them between the stops either side, km by road (roughly). */
  detourKm: number;
  /** The closest booked job on the route, and how far it is by road (roughly). */
  near: { id: string; km: number };
};

/** Further off a booked route than this isn't on the way. */
export const GAP_MAX_DETOUR_KM = 6;
/** Each day further out costs about this much detour: sooner is better when the drive is about the same. */
const PER_DAY_KM = 0.75;
/** A different person from the one who did the last visit costs a little: customers like a familiar face. */
const NEW_FACE_KM = 1;
const WEATHER_KM: Record<SlotWeather, number> = { ok: 0, unknown: 2, watch: 4, bad: Infinity };

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const GAP = "gap:";

/**
 * Extra driving to visit `x` at each place in a route (stops in time order): before the first stop, between each
 * pair, and after the last. Index i means "just before stop i"; index stops.length means "after the last".
 */
export function insertionCosts(stops: readonly LatLng[], x: LatLng): number[] {
  const n = stops.length;
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const prev = i > 0 ? stops[i - 1] : null;
    const next = i < n ? stops[i] : null;
    let km = 0;
    if (prev && next) km = haversineKm(prev, x) + haversineKm(x, next) - haversineKm(prev, next);
    else if (prev) km = haversineKm(prev, x);
    else if (next) km = haversineKm(x, next);
    out.push(Math.max(0, km) * ROAD_FACTOR);
  }
  return out;
}

type Window = {
  day: string;
  tz: string;
  open: number;
  close: number;
  step: number;
  minutes: number;
  pad: number;
  busy: readonly { s: number; e: number }[];
  capacity: number;
  /** Earliest and latest start, UTC ms. */
  from: number;
  to: number;
  /** Search from the latest start backwards: for a visit before the first stop, so it leads straight into it. */
  late: boolean;
  accept: (s: number, e: number) => boolean;
};

/** A start time on the booking grid inside the window with room on the route, or null. */
function slotIn(w: Window): number | null {
  const step = Math.max(5, w.step);
  const grid: number[] = [];
  for (let m = Math.ceil(w.open / step) * step; m + w.minutes <= w.close; m += step) grid.push(m);
  if (w.late) grid.reverse();
  for (const m of grid) {
    const s = localMs(w.day, m, w.tz);
    if (s < w.from || s > w.to) continue;
    const e = s + w.minutes * 60_000;
    let n = 0;
    for (const b of w.busy) if (b.s < e + w.pad && b.e > s - w.pad) n++;
    if (n >= w.capacity || !w.accept(s, e)) continue;
    return s;
  }
  return null;
}

/**
 * The best free slot for each customer on a route already booked, most important customer first. Each customer
 * takes their slot before the next is placed, so two never land in the same slot, and a neighbour can follow the
 * first one onto the same street. Customers with nothing close enough are left out.
 */
export function fillGaps(o: {
  tz: string;
  step: number;
  /** Travel time kept free either side of a job, minutes. */
  buffer?: number;
  /** Nothing starts before this (UTC ms). */
  notBefore: number;
  routes: readonly GapRoute[];
  customers: readonly GapCustomer[];
  weather: (c: GapCustomer, start: number, end: number) => SlotWeather;
  maxDetourKm?: number;
}): GapFit[] {
  if (!o.routes.length) return [];
  const pad = (o.buffer ?? 0) * 60_000;
  const max = o.maxDetourKm ?? GAP_MAX_DETOUR_KM;
  // Copies, so a placed customer joins the route here without touching the caller's.
  const routes = o.routes.map((r) => ({ ...r, stops: [...r.stops].sort((a, b) => a.s - b.s), busy: [...r.busy] }));
  const first = Math.min(...routes.map((r) => dayNumber(r.day)));
  const out: GapFit[] = [];

  for (const c of o.customers) {
    let best: { fit: GapFit; cost: number; route: (typeof routes)[number] } | null = null;
    for (const r of routes) {
      const booked = r.stops.filter((s) => !s.id.startsWith(GAP));
      if (!booked.length) continue;
      const base = (dayNumber(r.day) - first) * PER_DAY_KM + (c.people.length && !(r.personId && c.people.includes(r.personId)) ? NEW_FACE_KM : 0);
      const costs = insertionCosts(r.stops, c);
      for (let i = 0; i < costs.length; i++) {
        const km = costs[i];
        if (km > max || (best && km + base >= best.cost)) continue;
        const prev = i > 0 ? r.stops[i - 1] : null;
        const next = i < r.stops.length ? r.stops[i] : null;
        const w: Omit<Window, "accept"> = {
          day: r.day,
          tz: o.tz,
          open: r.open,
          close: r.close,
          step: o.step,
          minutes: c.minutes,
          pad,
          busy: r.busy,
          capacity: r.capacity,
          from: Math.max(o.notBefore, prev ? prev.e + pad : -Infinity),
          to: next ? next.s - pad - c.minutes * 60_000 : Infinity,
          late: !prev && Boolean(next),
        };
        // Good weather first; a borderline or not-yet-forecast slot only when there's no good one in this gap.
        let weather: SlotWeather = "ok";
        let start = slotIn({ ...w, accept: (s, e) => o.weather(c, s, e) === "ok" });
        if (start == null) {
          start = slotIn({ ...w, accept: (s, e) => o.weather(c, s, e) !== "bad" });
          if (start == null) continue;
          weather = o.weather(c, start, start + c.minutes * 60_000);
        }
        const cost = km + base + WEATHER_KM[weather];
        if (best && cost >= best.cost) continue;
        let near: GapFit["near"] | null = null;
        for (const s of booked) {
          const d = haversineKm(s, c) * ROAD_FACTOR;
          if (!near || d < near.km) near = { id: s.id, km: d };
        }
        best = {
          fit: { customerId: c.id, day: r.day, personId: r.personId, start, minutes: c.minutes, weather, detourKm: km, near: near! },
          cost,
          route: r,
        };
      }
    }
    if (!best) continue;
    out.push(best.fit);
    // The visit now takes up that slot: on its route, and against the business's capacity that day.
    const { start, minutes } = best.fit;
    const slot = { s: start, e: start + minutes * 60_000 };
    best.route.stops = [...best.route.stops, { id: `${GAP}${c.id}`, lat: c.lat, lng: c.lng, ...slot }].sort((a, b) => a.s - b.s);
    best.route.busy.push(slot);
    for (const r of routes) if (r !== best.route && r.day === best.route.day && r.personId === null) r.busy.push(slot);
  }
  return out;
}

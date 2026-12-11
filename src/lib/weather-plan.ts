/**
 * Finding a better time for jobs the weather is going to spoil: a slot with good weather and room for the crew,
 * on a day whose booked route already passes nearby. Pure, so the rain-day board, the booking form and the tests
 * share it.
 */
import { haversineKm, ROAD_FACTOR, type LatLng } from "@/lib/route-plan";
import { localMs, type WxLevel } from "@/lib/weather";
import { TZDate } from "@date-fns/tz";

/** Extra driving (km) to fit `x` into a route in its cheapest spot. Null when the route has no stops. */
export function insertionKm(route: readonly LatLng[], x: LatLng): number | null {
  if (!route.length) return null;
  let best = Math.min(haversineKm(x, route[0]), haversineKm(route[route.length - 1], x));
  for (let i = 0; i + 1 < route.length; i++) {
    best = Math.min(best, haversineKm(route[i], x) + haversineKm(x, route[i + 1]) - haversineKm(route[i], route[i + 1]));
  }
  return Math.max(0, best) * ROAD_FACTOR;
}

export type Busy = { s: number; e: number };

/**
 * The first start time on `day` (UTC ms) where a job of `duration` minutes fits: inside opening hours, on the
 * booking grid, not before `notBefore`, with fewer than `capacity` busy jobs overlapping it (travel buffer
 * included), and accepted by `accept` (the weather, say). Tries `prefer` (minutes after midnight) first, so a
 * moved job keeps its usual time when it can.
 */
export function firstFreeStart(o: {
  day: string;
  tz: string;
  open: number;
  close: number;
  step: number;
  duration: number;
  buffer?: number;
  busy: readonly Busy[];
  capacity: number;
  notBefore: number;
  prefer?: number | null;
  accept?: (start: number, end: number) => boolean;
}): number | null {
  const step = Math.max(5, o.step);
  const pad = (o.buffer ?? 0) * 60_000;
  const fits = (m: number) => {
    if (m < o.open || m + o.duration > o.close || m % step !== 0) return null;
    const s = localMs(o.day, m, o.tz);
    const e = s + o.duration * 60_000;
    if (s < o.notBefore) return null;
    let n = 0;
    for (const b of o.busy) if (b.s < e + pad && b.e > s - pad) n++;
    if (n >= o.capacity) return null;
    if (o.accept && !o.accept(s, e)) return null;
    return s;
  };
  if (o.prefer != null) {
    const s = fits(o.prefer);
    if (s != null) return s;
  }
  const first = Math.ceil(o.open / step) * step;
  for (let m = first; m + o.duration <= o.close; m += step) {
    const s = fits(m);
    if (s != null) return s;
  }
  return null;
}

/** A job as the planner sees it. Times are UTC ms. */
export type PlanJob = { id: string; startsAt: number; endsAt: number; lat: number | null; lng: number | null; assigneeIds: readonly string[] };

/** A day jobs can move to, with its opening hours in minutes after midnight. Closed days and holidays are left out. */
export type PlanDay = { day: string; open: number; close: number };

/** How good a slot's weather is; "unknown" past the end of the forecast. */
export type SlotWeather = WxLevel | "unknown";

export type MoveChoice = {
  day: string;
  /** New start, UTC ms. */
  start: number;
  weather: SlotWeather;
  /** Extra driving to fit it into that day's booked route; null when nothing else that day has a pin (or it has none). */
  detourKm: number | null;
  /** The closest job already booked that day, and how far (km by road, roughly). */
  near: { id: string; km: number } | null;
  /** Jobs already booked that day for the same people (or anyone, when nobody's assigned). */
  booked: number;
};

/** Driving out for one job on an otherwise empty day costs about this much, in km of detour. */
const EMPTY_DAY_KM = 15;
/** Every day further from the original date costs about this much. */
const PER_DAY_KM = 3;
/** Moving a job earlier asks more of the customer than moving it later. */
const EARLIER_KM = 5;
const WEATHER_KM: Record<SlotWeather, number> = { ok: 0, watch: 12, unknown: 15, bad: Infinity };

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** The cost the planner minimizes, in rough km: detour, days moved, and how sure the weather is. */
export function choiceCost(c: Pick<MoveChoice, "day" | "detourKm" | "weather">, fromDay: string): number {
  const days = dayNumber(c.day) - dayNumber(fromDay);
  return (c.detourKm ?? EMPTY_DAY_KM) + Math.abs(days) * PER_DAY_KM + (days < 0 ? EARLIER_KM : 0) + WEATHER_KM[c.weather];
}

const localDay = (ms: number, tz: string) => {
  const z = new TZDate(ms, tz);
  return `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, "0")}-${String(z.getDate()).padStart(2, "0")}`;
};
const localMinutes = (ms: number, tz: string) => {
  const z = new TZDate(ms, tz);
  return z.getHours() * 60 + z.getMinutes();
};

const pinned = (j: PlanJob): j is PlanJob & LatLng => j.lat != null && j.lng != null;

/**
 * New times for `move` (job ids, handled in order), best first. Each job takes its best choice before the next
 * is planned, so two moved jobs never land in the same slot and a second job can follow the first to the same
 * street. A job can stay on its own day at a drier time. Jobs still waiting for a new time keep their slot, so
 * nothing is planned on top of them, but they aren't a route to join: they're probably leaving it.
 */
export function planMoves(o: {
  tz: string;
  days: readonly PlanDay[];
  step: number;
  buffer?: number;
  /** How many jobs can run at once when a job has nobody assigned. */
  capacity: number;
  notBefore: number;
  jobs: readonly PlanJob[];
  move: readonly string[];
  weather: (job: PlanJob, start: number, end: number) => SlotWeather;
  keep?: number;
}): Map<string, MoveChoice[]> {
  const placed = new Map(o.jobs.map((j) => [j.id, j]));
  const waiting = new Set(o.move);
  const out = new Map<string, MoveChoice[]>();
  for (const id of o.move) {
    const job = placed.get(id);
    if (!job) continue;
    const duration = Math.max(15, Math.round((job.endsAt - job.startsAt) / 60_000));
    const fromDay = localDay(job.startsAt, o.tz);
    const prefer = localMinutes(job.startsAt, o.tz);
    const mine = (j: PlanJob) => j.id !== id && (!job.assigneeIds.length || j.assigneeIds.some((a) => job.assigneeIds.includes(a)));
    const choices: { choice: MoveChoice; cost: number }[] = [];
    for (const d of o.days) {
      const dayStart = localMs(d.day, 0, o.tz);
      const dayEnd = localMs(d.day, 24 * 60, o.tz);
      const sameDay = [...placed.values()].filter((j) => mine(j) && j.startsAt < dayEnd && j.endsAt > dayStart).sort((a, b) => a.startsAt - b.startsAt);
      const staying = sameDay.filter((j) => !waiting.has(j.id));
      const base = {
        day: d.day,
        tz: o.tz,
        open: d.open,
        close: d.close,
        step: o.step,
        duration,
        buffer: o.buffer,
        busy: sameDay.map((j) => ({ s: j.startsAt, e: j.endsAt })),
        capacity: job.assigneeIds.length ? 1 : o.capacity,
        notBefore: o.notBefore,
        prefer,
      };
      // Good weather first; a borderline or not-yet-forecast slot only when there's no good one that day.
      let weather: SlotWeather = "ok";
      let start = firstFreeStart({ ...base, accept: (s, e) => o.weather(job, s, e) === "ok" });
      if (start == null) {
        start = firstFreeStart({ ...base, accept: (s, e) => o.weather(job, s, e) !== "bad" });
        if (start != null) weather = o.weather(job, start, start + duration * 60_000);
      }
      if (start == null) continue;
      // Staying on the same day only makes sense at a different time.
      if (d.day === fromDay && start === job.startsAt) continue;
      const route = staying.filter(pinned);
      const detourKm = pinned(job) ? insertionKm(route, job) : null;
      let near: MoveChoice["near"] = null;
      if (pinned(job)) {
        for (const r of route) {
          const km = haversineKm(r, job) * ROAD_FACTOR;
          if (!near || km < near.km) near = { id: r.id, km };
        }
      }
      const choice = { day: d.day, start, weather, detourKm, near, booked: staying.length };
      choices.push({ choice, cost: choiceCost(choice, fromDay) });
    }
    choices.sort((a, b) => a.cost - b.cost || a.choice.start - b.choice.start);
    const best = choices[0]?.choice;
    out.set(
      id,
      choices.slice(0, o.keep ?? 3).map((c) => c.choice),
    );
    if (best) {
      placed.set(id, { ...job, startsAt: best.start, endsAt: best.start + duration * 60_000 });
      waiting.delete(id);
    }
  }
  return out;
}

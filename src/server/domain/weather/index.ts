import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { addresses, customers, jobs, organizations, type BusinessHours } from "@/server/db/schema";
import { forecasts } from "@/server/integrations/weather";
import { searchPlaces } from "@/server/integrations/geocoding";
import { systemDb } from "@/server/db/client";
import { haversineKm } from "@/lib/route-plan";
import { formatInTz, shiftIsoDay, todayIso } from "@/lib/dates";
import {
  forecastDays,
  judge,
  localMs,
  summarize,
  wxCell,
  wxRules,
  type WxCell,
  type WxDay,
  type WxPoint,
  type WxRules,
  type WxView,
} from "@/lib/weather";

export type { WxView };
import { planMoves, type MoveChoice, type PlanDay, type PlanJob, type SlotWeather } from "@/lib/weather-plan";
import { pinUpcomingJobAddresses } from "./pins";
import { query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { concurrentCapacity, loadSchedulingRules } from "../scheduling";
import { routeJobs } from "../jobs";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Jobs and days get a forecast this far ahead. MET goes a little further, but the last days are rough. */
export const WX_DAYS = 7;
/** How many days ahead the planner looks for a better time. Days past the forecast count as "unknown". */
const PLAN_DAYS = 10;
/** A job with no forecast of its own borrows the nearest one loaded, if it's this close (km). */
const NEAR_KM = 30;

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

type Spot = { lat: number | null; lng: number | null };
type Booked = Spot & { startsAt: Date | string | null; endsAt: Date | string | null };

type WxContext = {
  tz: string;
  business: string;
  city: string | null;
  hours: BusinessHours;
  holidays: Map<string, string>;
  rules: WxRules | null;
  area: WxCell | null;
  step: number;
  buffer: number;
};

/**
 * The business's own address on the map, found once from the address in its settings and then remembered. Null when it
 * has no street address or the lookup finds nothing. Changing the address in settings clears it so it's found again.
 */
const lookedUpAt = new Map<string, number>();

async function homeCell(tx: Tx, organizationId: string): Promise<WxCell | null> {
  const [o] = await tx
    .select({ lat: organizations.lat, lng: organizations.lng, line1: organizations.addressLine1, city: organizations.city, province: organizations.province, postal: organizations.postalCode, country: organizations.country })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  if (!o) return null;
  if (o.lat != null && o.lng != null) return wxCell(o.lat, o.lng);
  if (!o.line1 && !o.postal && !o.city) return null;
  // A lookup that found nothing isn't repeated on every page load.
  if (Date.now() - (lookedUpAt.get(organizationId) ?? 0) < 10 * 60_000) return null;
  lookedUpAt.set(organizationId, Date.now());
  const q = [o.line1, o.city, o.province, o.postal, o.country === "US" ? "USA" : "Canada"].filter(Boolean).join(", ");
  const hit = (await searchPlaces(q))[0];
  if (!hit) return null;
  // A separate connection, so a slow lookup never holds this read open and a failed save never breaks the page.
  await systemDb().update(organizations).set({ lat: hit.lat, lng: hit.lng }).where(eq(organizations.id, organizationId)).catch(() => null);
  return wxCell(hit.lat, hit.lng);
}

/**
 * Where the business is, as a forecast cell: its own address first, else the middle of its recent and upcoming job
 * addresses, all its addresses, or its leads. Null for a business with nothing on the map yet. Jobs don't use this
 * unless they have no pin of their own: each job is forecast where it is.
 */
export async function orgArea(tx: Tx, organizationId: string): Promise<WxCell | null> {
  const home = await homeCell(tx, organizationId);
  if (home) return home;
  const tries = [
    sql`select percentile_cont(0.5) within group (order by a.lat) as lat, percentile_cont(0.5) within group (order by a.lng) as lng
        from jobs j join addresses a on a.id = j.address_id
        where j.organization_id = ${organizationId} and j.deleted_at is null and a.deleted_at is null
          and a.lat is not null and a.lng is not null
          and j.starts_at >= now() - interval '60 days' and j.starts_at < now() + interval '14 days'`,
    sql`select percentile_cont(0.5) within group (order by lat) as lat, percentile_cont(0.5) within group (order by lng) as lng
        from addresses where organization_id = ${organizationId} and deleted_at is null and lat is not null and lng is not null`,
    sql`select percentile_cont(0.5) within group (order by lat) as lat, percentile_cont(0.5) within group (order by lng) as lng
        from leads where organization_id = ${organizationId} and deleted_at is null and lat is not null and lng is not null`,
  ];
  for (const q of tries) {
    const [row] = await tx.execute<{ lat: number | string | null; lng: number | string | null }>(q);
    const cell = wxCell(row?.lat == null ? null : Number(row.lat), row?.lng == null ? null : Number(row.lng));
    if (cell) return cell;
  }
  return null;
}

async function loadContext(tx: Tx, organizationId: string): Promise<WxContext> {
  const sched = await loadSchedulingRules(tx, organizationId);
  const [org] = await tx.select({ industries: organizations.industries, name: organizations.name, city: organizations.city }).from(organizations).where(eq(organizations.id, organizationId));
  return {
    tz: sched.timezone,
    business: org?.name ?? "",
    city: org?.city ?? null,
    hours: sched.businessHours,
    holidays: sched.holidays,
    rules: wxRules(org?.industries, sched.settings?.weather),
    area: await orgArea(tx, organizationId),
    step: sched.settings?.bookingIntervalMinutes ?? 30,
    buffer: sched.settings?.defaultTravelBufferMinutes ?? 0,
  };
}

const msOf = (d: Date | string | null | undefined) => (d == null ? null : new Date(d).getTime());

/** Forecasts for one page: the business's area plus the cells its jobs are in, read once. */
export class WeatherKit {
  constructor(
    readonly tz: string,
    readonly hours: BusinessHours,
    readonly rules: WxRules | null,
    readonly area: WxCell | null,
    private readonly loaded: Map<string, { cell: WxCell; points: WxPoint[] }>,
    readonly now: number,
  ) {}

  /** Whether there's any forecast at all (none for a business with nothing on the map, or when MET is down). */
  get ready() {
    return this.loaded.size > 0;
  }

  /** Forecast steps for a spot: its own cell, else the nearest one loaded close by. No pin: the business's area. */
  pointsAt(spot?: Spot | null): WxPoint[] | null {
    const cell = spot ? wxCell(spot.lat, spot.lng) : null;
    if (!cell) return this.area ? (this.loaded.get(this.area.key)?.points ?? null) : null;
    const own = this.loaded.get(cell.key);
    if (own) return own.points;
    let best: { km: number; points: WxPoint[] } | null = null;
    for (const l of this.loaded.values()) {
      const km = haversineKm(cell, l.cell);
      if (km <= NEAR_KM && (!best || km < best.km)) best = { km, points: l.points };
    }
    return best?.points ?? null;
  }

  /** The weather at a spot between two times. Null past the end of the forecast. */
  slot(spot: Spot | null | undefined, from: number, to: number): WxView | null {
    const points = this.pointsAt(spot);
    const summary = points ? summarize(points, from, to) : null;
    return summary ? { summary, verdict: judge(summary, this.rules) } : null;
  }

  /** The weather over a job's booked hours, for jobs that haven't finished and start within the next week. */
  job(j: Booked): WxView | null {
    const s = msOf(j.startsAt);
    if (s == null || s - this.now > WX_DAYS * DAY) return null;
    let e = msOf(j.endsAt) ?? s + HOUR;
    if (e <= s) e = s + HOUR;
    if (e <= this.now) return null;
    return this.slot(j, s, e);
  }

  /** Working-hours forecasts for the next `n` local days, today first, at a spot (or the area). */
  days(n: number = WX_DAYS, spot?: Spot | null): WxDay[] {
    const points = this.pointsAt(spot);
    if (!points) return [];
    const today = todayIso(this.tz);
    return forecastDays(
      points,
      Array.from({ length: n }, (_, i) => shiftIsoDay(today, i)),
      this.tz,
      this.hours,
      this.rules,
    );
  }
}

async function kitFor(ctx: WxContext, spots: readonly (Spot | null | undefined)[]): Promise<WeatherKit> {
  // The area first, then the cells with the most jobs, so the per-page cap only ever drops the stragglers.
  const counts = new Map<string, { cell: WxCell; n: number }>();
  for (const s of spots) {
    const c = s ? wxCell(s.lat, s.lng) : null;
    if (!c) continue;
    const e = counts.get(c.key);
    if (e) e.n++;
    else counts.set(c.key, { cell: c, n: 1 });
  }
  const cells = [ctx.area, ...[...counts.values()].sort((a, b) => b.n - a.n).map((e) => e.cell)].filter((c): c is WxCell => Boolean(c));
  const got = await forecasts(cells);
  const loaded = new Map<string, { cell: WxCell; points: WxPoint[] }>();
  for (const c of cells) {
    const points = got.get(c.key);
    if (points?.length) loaded.set(c.key, { cell: c, points });
  }
  return new WeatherKit(ctx.tz, ctx.hours, ctx.rules, ctx.area, loaded, Date.now());
}

/** The business's weather rules and the forecasts for its area and the given spots (job pins, usually). */
export async function weatherKit(actor: Actor, spots: readonly (Spot | null | undefined)[] = []): Promise<WeatherKit> {
  const ctx = await query(actor, null, (tx) => loadContext(tx, actor.organizationId));
  return kitFor(ctx, spots);
}

/** Today and the stretch the planner looks at, as local midnights. */
function planRange(tz: string) {
  const today = todayIso(tz);
  return { today, from: new Date(localMs(today, 0, tz)), to: new Date(localMs(shiftIsoDay(today, PLAN_DAYS), 0, tz)) };
}

/** Days jobs can move to: open days (not holidays) from today, with their hours in minutes after midnight. */
function planDays(ctx: WxContext, today: string, n: number): PlanDay[] {
  const out: PlanDay[] = [];
  for (let i = 0; i < n; i++) {
    const day = shiftIsoDay(today, i);
    if (ctx.holidays.has(day)) continue;
    const h = ctx.hours?.[DAY_KEYS[new Date(`${day}T12:00:00Z`).getUTCDay()]];
    if (!h) continue;
    const open = toMin(h.open);
    const close = toMin(h.close);
    if (close > open) out.push({ day, open, close });
  }
  return out;
}

type RouteRow = Awaited<ReturnType<typeof routeJobs>>[number];

const planJob = (r: RouteRow): PlanJob | null =>
  r.startsAt && r.endsAt ? { id: r.id, startsAt: r.startsAt.getTime(), endsAt: r.endsAt.getTime(), lat: r.lat, lng: r.lng, assigneeIds: r.assignees.map((a) => a.id) } : null;

export type WxWeekDay = WxDay & { jobs: number; bad: number; watch: number };
export type WxWeek = {
  /** False when there's no forecast to show (nothing on the map yet, or MET unreachable with nothing stored). */
  located: boolean;
  /** The town the forecast is for: the business's own, as set in company settings. */
  place: string | null;
  rules: WxRules | null;
  /** The next hour in the business's area. */
  next: WxView | null;
  /** Today and the six days after it, over working hours, with the booked jobs the weather puts at risk. */
  days: WxWeekDay[];
  /** Weather for each booked job this week, by job id. */
  jobs: Record<string, WxView>;
  /** Booked jobs this week the weather will probably stop. */
  flagged: number;
};

/** The week ahead in the business's area, and how the weather lines up with what's booked. */
export async function weekWeather(actor: Actor): Promise<WxWeek> {
  const tz = actor.timezone;
  const today = todayIso(tz);
  const from = new Date(localMs(today, 0, tz));
  const to = new Date(localMs(shiftIsoDay(today, WX_DAYS), 0, tz));
  await pinUpcomingJobAddresses(actor.organizationId);
  const [ctx, rows] = await Promise.all([
    query(actor, null, (tx) => loadContext(tx, actor.organizationId)),
    can(actor, "calendar.view") ? routeJobs(actor, from, to) : Promise.resolve([] as RouteRow[]),
  ]);
  const kit = await kitFor(ctx, rows);
  const jobs: Record<string, WxView> = {};
  for (const r of rows) {
    const view = kit.job(r);
    if (view) jobs[r.id] = view;
  }
  const days = countDays(kit, rows, jobs);
  const flagged = days.reduce((n, d) => n + d.bad, 0);
  return { located: kit.ready, place: ctx.city, rules: ctx.rules, next: kit.slot(null, kit.now, kit.now + HOUR), days, jobs, flagged };
}

/** The week's days in the area, each with how many booked jobs fall on it and how many of those the weather puts at risk. */
function countDays(kit: WeatherKit, rows: readonly RouteRow[], views: Record<string, WxView>): WxWeekDay[] {
  const days: WxWeekDay[] = kit.days(WX_DAYS).map((d) => ({ ...d, jobs: 0, bad: 0, watch: 0 }));
  const byDay = new Map(days.map((d) => [d.day, d]));
  for (const r of rows) {
    if (!r.startsAt) continue;
    const d = byDay.get(formatInTz(r.startsAt, kit.tz, "yyyy-MM-dd"));
    if (!d) continue;
    d.jobs++;
    const level = views[r.id]?.verdict.level;
    if (level === "bad") d.bad++;
    else if (level === "watch") d.watch++;
  }
  return days;
}

/** The forecast over one booked job's hours. Null when it's over, more than a week out, or there's no forecast. */
export async function jobWeather(actor: Actor, j: Booked): Promise<WxView | null> {
  return (await weatherKit(actor, [j])).job(j);
}

/** Weather for a list of jobs (a calendar range, a job list), by job id, plus the area's days over the same span. */
export async function jobsWeather(
  actor: Actor,
  list: readonly (Booked & { id: string })[],
): Promise<{ located: boolean; jobs: Record<string, WxView>; days: Record<string, WxDay> }> {
  const kit = await weatherKit(actor, list);
  const jobs: Record<string, WxView> = {};
  for (const j of list) {
    const v = kit.job(j);
    if (v) jobs[j.id] = v;
  }
  const days: Record<string, WxDay> = {};
  for (const d of kit.days(WX_DAYS)) if (d.summary) days[d.day] = d;
  return { located: kit.ready, jobs, days };
}

/** A suggested new time, ready for the page. */
export type WxMove = {
  day: string;
  /** New start, ISO. */
  start: string;
  weather: SlotWeather;
  view: WxView | null;
  detourKm: number | null;
  /** The closest job already booked that day ("#1042 Ann Lee") and roughly how far by road. */
  near: { label: string; km: number } | null;
  booked: number;
};

function toMove(c: MoveChoice, duration: number, spot: Spot, kit: WeatherKit, rows: readonly RouteRow[]): WxMove {
  const near = c.near ? rows.find((r) => r.id === c.near!.id) : undefined;
  return {
    day: c.day,
    start: new Date(c.start).toISOString(),
    weather: c.weather,
    view: kit.slot(spot, c.start, c.start + duration * 60_000),
    detourKm: c.detourKm == null ? null : Math.round(c.detourKm * 10) / 10,
    near: near && c.near ? { label: `#${near.number} ${near.customerName}`, km: Math.round(c.near.km * 10) / 10 } : null,
    booked: c.booked,
  };
}

const slotLevel = (kit: WeatherKit) => (job: Spot, s: number, e: number): SlotWeather => kit.slot(job, s, e)?.verdict.level ?? "unknown";

export type WxBoardJob = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  customerName: string;
  /** For "Hi Ann" in a text; null for a business with no contact name. */
  firstName: string | null;
  customerPhone: string | null;
  address: string | null;
  startsAt: string;
  endsAt: string;
  people: string[];
  view: WxView;
  /** Scheduled (not under way) and more than an hour out, so it can still be moved. */
  movable: boolean;
  moves: WxMove[];
};

export type WxBoard = {
  tz: string;
  /** The business's name, for the text that proposes a new time. */
  business: string;
  rules: WxRules | null;
  located: boolean;
  days: WxWeekDay[];
  bad: WxBoardJob[];
  watch: WxBoardJob[];
  canMove: boolean;
};

/**
 * The rain-day board: booked jobs in the next week the weather will probably stop, each with better times on a
 * day with good weather, room for the same people, and (where it can) a route that already passes nearby.
 */
export async function weatherBoard(actor: Actor): Promise<WxBoard> {
  const { today, from, to } = planRange(actor.timezone);
  const [ctx, rows, capacity] = await Promise.all([
    query(actor, "calendar.view", (tx) => loadContext(tx, actor.organizationId)),
    routeJobs(actor, from, to),
    query(actor, null, (tx) => concurrentCapacity(tx, actor.organizationId)),
  ]);
  const kit = await kitFor(ctx, rows);
  const canMove = can(actor, "calendar.schedule");
  const now = kit.now;

  const looked = rows.map((r) => ({ r, view: kit.job(r) })).filter((x): x is { r: RouteRow; view: WxView } => Boolean(x.view && x.r.startsAt && x.r.endsAt));
  const movable = (r: RouteRow) => (r.status === "scheduled" || r.status === "rescheduled") && r.startsAt!.getTime() > now + HOUR;
  const bad = looked.filter((x) => x.view.verdict.level === "bad");
  const watch = looked.filter((x) => x.view.verdict.level === "watch");

  const plans =
    canMove && bad.length
      ? planMoves({
          tz: ctx.tz,
          days: planDays(ctx, today, PLAN_DAYS),
          step: ctx.step,
          buffer: ctx.buffer,
          capacity,
          notBefore: now + HOUR,
          jobs: rows.map(planJob).filter((j): j is PlanJob => Boolean(j)),
          move: bad.filter((x) => movable(x.r)).map((x) => x.r.id),
          weather: slotLevel(kit),
        })
      : new Map<string, MoveChoice[]>();

  const firstNames = new Map<string, string | null>();
  const ids = [...new Set(bad.map((x) => x.r.customerId).filter((id): id is string => Boolean(id)))];
  if (ids.length) {
    const found = await query(actor, null, (tx) =>
      tx.select({ id: customers.id, firstName: customers.firstName }).from(customers).where(and(eq(customers.organizationId, actor.organizationId), inArray(customers.id, ids))),
    );
    for (const c of found) firstNames.set(c.id, c.firstName?.trim() || null);
  }

  const card = ({ r, view }: { r: RouteRow; view: WxView }): WxBoardJob => {
    const duration = Math.round((r.endsAt!.getTime() - r.startsAt!.getTime()) / 60_000);
    return {
      id: r.id,
      number: r.number,
      title: r.title,
      status: r.status,
      customerName: r.customerName,
      firstName: (r.customerId && firstNames.get(r.customerId)) || null,
      customerPhone: r.customerPhone,
      address: r.address,
      startsAt: r.startsAt!.toISOString(),
      endsAt: r.endsAt!.toISOString(),
      people: r.assignees.map((a) => a.name),
      view,
      movable: movable(r),
      moves: (plans.get(r.id) ?? []).map((c) => toMove(c, duration, r, kit, rows)),
    };
  };
  const views: Record<string, WxView> = {};
  for (const x of looked) views[x.r.id] = x.view;
  return {
    tz: ctx.tz,
    business: ctx.business,
    rules: ctx.rules,
    located: kit.ready,
    days: countDays(kit, rows, views),
    bad: bad.map(card),
    watch: watch.map(card),
    canMove,
  };
}

export type WxBookingHelp = {
  /** Whose forecast this is: the job's address, or the business's area when the address has no pin. */
  at: "address" | "area" | null;
  rules: WxRules | null;
  /** The weather at the picked time, when it's within the next week. */
  slot: WxView | null;
  days: WxDay[];
  /** Good times close to jobs already booked, best first. */
  moves: WxMove[];
};

/**
 * Weather for the booking form: the forecast at the picked time and place, the week ahead there, and the best
 * times to book it around the jobs already on the calendar.
 */
export async function bookingHelp(
  actor: Actor,
  input: {
    addressId?: string | null;
    /** A pin for an address that isn't saved yet (a new customer's), used when there's no addressId. */
    lat?: number | null;
    lng?: number | null;
    startsAt?: string | null;
    durationMinutes?: number | null;
    /** The job being rescheduled, so it doesn't count against itself. Its address is used when none is given. */
    jobId?: string | null;
    assigneeIds?: readonly string[];
  },
): Promise<WxBookingHelp> {
  const { today, from, to } = planRange(actor.timezone);
  const pinOf = (): Promise<Spot | null> => {
    if (!input.addressId && input.lat != null && input.lng != null) return Promise.resolve({ lat: input.lat, lng: input.lng });
    if (!input.addressId && !input.jobId) return Promise.resolve(null);
    return query(actor, null, async (tx) => {
      const [a] = input.addressId
        ? await tx
            .select({ lat: addresses.lat, lng: addresses.lng })
            .from(addresses)
            .where(and(eq(addresses.id, input.addressId), eq(addresses.organizationId, actor.organizationId), isNull(addresses.deletedAt)))
        : await tx
            .select({ lat: addresses.lat, lng: addresses.lng })
            .from(jobs)
            .innerJoin(addresses, eq(addresses.id, jobs.addressId))
            .where(and(eq(jobs.id, input.jobId!), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
      return a ?? null;
    });
  };
  const [ctx, rows, capacity, pin] = await Promise.all([
    query(actor, "calendar.schedule", (tx) => loadContext(tx, actor.organizationId)),
    routeJobs(actor, from, to),
    query(actor, null, (tx) => concurrentCapacity(tx, actor.organizationId)),
    pinOf(),
  ]);
  const spot: Spot = wxCell(pin?.lat, pin?.lng) ? { lat: pin!.lat, lng: pin!.lng } : { lat: null, lng: null };
  const kit = await kitFor(ctx, [spot, ...rows]);
  const duration = Math.min(16 * 60, Math.max(15, Math.round(input.durationMinutes ?? 60)));
  const start = msOf(input.startsAt);
  const picked = start != null && !Number.isNaN(start) ? start : null;

  const id = input.jobId ?? "new";
  const others = rows.filter((r) => r.id !== id).map(planJob).filter((j): j is PlanJob => Boolean(j));
  const job: PlanJob = {
    id,
    // With no time picked, plan from the start of today so every open slot is a choice.
    startsAt: picked ?? from.getTime(),
    endsAt: (picked ?? from.getTime()) + duration * 60_000,
    lat: spot.lat,
    lng: spot.lng,
    assigneeIds: [...(input.assigneeIds ?? [])],
  };
  const choices =
    planMoves({
      tz: ctx.tz,
      days: planDays(ctx, today, PLAN_DAYS),
      step: ctx.step,
      buffer: ctx.buffer,
      capacity,
      notBefore: kit.now + HOUR,
      jobs: [...others, job],
      move: [id],
      weather: slotLevel(kit),
    }).get(id) ?? [];
  return {
    at: wxCell(spot.lat, spot.lng) ? "address" : ctx.area ? "area" : null,
    rules: ctx.rules,
    slot: picked != null ? kit.job({ ...spot, startsAt: new Date(picked), endsAt: new Date(picked + duration * 60_000) }) : null,
    days: kit.days(WX_DAYS, spot),
    moves: choices.map((c) => toMove(c, duration, spot, kit, rows)),
  };
}

/**
 * The booked stretch the gap filler plans around: open days from today, the jobs booked on them, the business's
 * booking grid and capacity, and the forecast for each slot.
 */
export async function bookedStretch(actor: Actor) {
  const { today, from, to } = planRange(actor.timezone);
  const [ctx, rows, capacity] = await Promise.all([
    query(actor, "calendar.view", (tx) => loadContext(tx, actor.organizationId)),
    routeJobs(actor, from, to),
    query(actor, null, (tx) => concurrentCapacity(tx, actor.organizationId)),
  ]);
  const kit = await kitFor(ctx, rows);
  return {
    tz: ctx.tz,
    step: ctx.step,
    buffer: ctx.buffer,
    capacity,
    days: planDays(ctx, today, PLAN_DAYS),
    rows,
    kit,
    weather: slotLevel(kit),
    /** Nothing is suggested sooner than this (UTC ms). */
    notBefore: kit.now + HOUR,
  };
}

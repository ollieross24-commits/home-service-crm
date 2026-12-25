import "server-only";
import { TZDate } from "@date-fns/tz";
import { addDays, addMinutes, format } from "date-fns";
import { and, eq, gt, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { DEFAULT_MAX_PER_DAY, DEFAULT_WINDOW_MINUTES, MAX_PER_DAY_LIMIT, pickWindows, type OnlineDay } from "@/lib/booking-windows";
import { haversineKm, type LatLng } from "@/lib/route-plan";
import { addresses, bookingBlocks, crews, holidays, jobAssignments, jobs, memberships, organizations, roles, user, type BusinessHours, type OrgSettings } from "@/server/db/schema";

export type BookingProblem = { code: "HOLIDAY" | "CLOSED_DAY" | "OUTSIDE_HOURS" | "TOO_SHORT" | "MISALIGNED" | "IN_PAST" | "TOO_SOON"; message: string };

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export type OrgSchedulingRules = {
  timezone: string;
  businessHours: BusinessHours;
  settings: OrgSettings;
  holidays: Map<string, string>;
};

export async function loadSchedulingRules(tx: Tx, organizationId: string, from?: Date, to?: Date): Promise<OrgSchedulingRules> {
  const [org] = await tx
    .select({ timezone: organizations.timezone, businessHours: organizations.businessHours, settings: organizations.settings })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  const fromD = from ? format(addDays(from, -1), "yyyy-MM-dd") : "1900-01-01";
  const toD = to ? format(addDays(to, 1), "yyyy-MM-dd") : "2999-12-31";
  const hol = await tx
    .select({ date: holidays.date, name: holidays.name })
    .from(holidays)
    .where(and(eq(holidays.organizationId, organizationId), eq(holidays.closed, true), sql`${holidays.date} between ${fromD} and ${toD}`));
  return { timezone: org.timezone, businessHours: org.businessHours, settings: org.settings, holidays: new Map(hol.map((h) => [h.date, h.name])) };
}

/** Local wall-clock parts of an instant in the org's time zone. */
export function localParts(d: Date, tz: string) {
  const z = new TZDate(d.getTime(), tz);
  return { date: format(z, "yyyy-MM-dd"), minutes: z.getHours() * 60 + z.getMinutes(), dow: z.getDay() };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Whether the business is inside its opening hours right now, and not on a closed holiday. */
export function isOpenNow(rules: OrgSchedulingRules, now: Date): boolean {
  const l = localParts(now, rules.timezone);
  const h = rules.businessHours[DAY_KEYS[l.dow]];
  return !!h && !rules.holidays.has(l.date) && l.minutes >= toMin(h.open) && l.minutes < toMin(h.close);
}

/** Business rules for a booking window. Double-booking is checked separately (and enforced by the database). */
export function checkBookingWindow(rules: OrgSchedulingRules, start: Date, end: Date, opts: { now?: Date; minNoticeHours?: number | null } = {}): BookingProblem[] {
  const problems: BookingProblem[] = [];
  const s = localParts(start, rules.timezone);
  const e = localParts(new Date(end.getTime() - 1), rules.timezone);
  const duration = (end.getTime() - start.getTime()) / 60000;
  const interval = rules.settings.bookingIntervalMinutes ?? 30;
  if (opts.now && start < opts.now) problems.push({ code: "IN_PAST", message: "That time has already passed." });
  if (opts.now && opts.minNoticeHours && start.getTime() - opts.now.getTime() < opts.minNoticeHours * 3600_000) {
    problems.push({ code: "TOO_SOON", message: `Bookings need at least ${opts.minNoticeHours} hours' notice.` });
  }
  const holiday = rules.holidays.get(s.date) ?? (e.date !== s.date ? rules.holidays.get(e.date) : undefined);
  if (holiday) problems.push({ code: "HOLIDAY", message: `Closed for ${holiday}.` });
  const hours = rules.businessHours[DAY_KEYS[s.dow]];
  if (!hours) problems.push({ code: "CLOSED_DAY", message: "The business is closed that day." });
  else if (s.date !== e.date || s.minutes < toMin(hours.open) || e.minutes + 1 > toMin(hours.close)) {
    problems.push({ code: "OUTSIDE_HOURS", message: `Outside business hours (${hours.open}–${hours.close}).` });
  }
  const minLen = rules.settings.minJobDurationMinutes ?? 0;
  if (minLen > 0 && duration < minLen) problems.push({ code: "TOO_SHORT", message: `Jobs must be at least ${minLen} minutes.` });
  if (s.minutes % interval !== 0) problems.push({ code: "MISALIGNED", message: `Start times must be on ${interval}-minute steps.` });
  return problems;
}

export type Conflict = { userId: string; userName: string; jobId: string; jobNumber: number; startsAt: Date; endsAt: Date };

/** Existing active assignments that overlap the window for any of these people. */
export async function findConflicts(tx: Tx, organizationId: string, userIds: string[], start: Date, end: Date, excludeJobId?: string): Promise<Conflict[]> {
  if (!userIds.length) return [];
  const rows = await tx
    .select({ userId: jobAssignments.userId, userName: user.name, jobId: jobs.id, jobNumber: jobs.number, startsAt: jobs.startsAt, endsAt: jobs.endsAt })
    .from(jobAssignments)
    .innerJoin(jobs, eq(jobs.id, jobAssignments.jobId))
    .innerJoin(user, eq(user.id, jobAssignments.userId))
    .where(
      and(
        eq(jobAssignments.organizationId, organizationId),
        eq(jobAssignments.active, true),
        inArray(jobAssignments.userId, userIds),
        isNull(jobs.deletedAt),
        lt(jobs.startsAt, end),
        gt(jobs.endsAt, start),
        excludeJobId ? ne(jobs.id, excludeJobId) : undefined,
      ),
    );
  return rows.map((r) => ({ ...r, startsAt: r.startsAt!, endsAt: r.endsAt! }));
}

/** How many jobs can run at the same time: active crews, else active field staff, minimum 1. */
export async function concurrentCapacity(tx: Tx, organizationId: string): Promise<number> {
  const [{ c }] = await tx.select({ c: sql<number>`count(*)::int` }).from(crews).where(and(eq(crews.organizationId, organizationId), eq(crews.active, true)));
  if (c > 0) return c;
  const [{ f }] = await tx
    .select({ f: sql<number>`count(*)::int` })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active"), eq(roles.key, "technician")));
  return Math.max(1, f);
}

/** Format a Postgres tstzrange literal. */
export function rangeLiteral(start: Date, end: Date) {
  return `[${start.toISOString()},${end.toISOString()})`;
}

// ---------- Online booking ----------

/** How the business has set online booking up. Blank settings use the defaults. */
export function onlineBookingRules(settings: OrgSettings) {
  const windowMinutes = settings.onlineWindowMinutes && settings.onlineWindowMinutes >= 30 ? settings.onlineWindowMinutes : DEFAULT_WINDOW_MINUTES;
  const maxPerDay = settings.onlineMaxPerDay && settings.onlineMaxPerDay >= 1 ? Math.min(MAX_PER_DAY_LIMIT, settings.onlineMaxPerDay) : DEFAULT_MAX_PER_DAY;
  return { windowMinutes, maxPerDay };
}

type Block = { dateFrom: string; dateTo: string; startMinute: number | null; endMinute: number | null };

/** True when online booking is switched off for any of the minutes from `from` to `to` (exclusive) on `date`. */
function isBlocked(blocks: readonly Block[], date: string, from: number, to: number) {
  return blocks.some((b) => b.dateFrom <= date && date <= b.dateTo && (b.startMinute == null || b.endMinute == null || (from < b.endMinute && to > b.startMinute)));
}

/**
 * Every window a customer could book online, per day: the arrival windows laid end to end from opening time, that pass the
 * business rules, haven't been switched off, and still have someone free. Jobs already on the calendar and requests waiting
 * for an answer both use up capacity. Days the business is closed aren't listed. A day with windows but none open, because
 * it's booked up or the business blocked it, comes back with no open ones: the customer only ever sees "fully booked".
 */
/** A booked job this close (straight line, km) counts as "we're in your area" for the customer booking. */
const NEARBY_KM = 4;

async function openWindows(tx: Tx, organizationId: string, opts: { from: Date; days: number; durationMinutes: number; minNoticeHours?: number | null; now?: Date; near?: LatLng | null }) {
  const now = opts.now ?? new Date();
  const to = addDays(opts.from, opts.days + 1);
  const rules = await loadSchedulingRules(tx, organizationId, opts.from, to);
  const { windowMinutes } = onlineBookingRules(rules.settings);
  const capacity = await concurrentCapacity(tx, organizationId);
  const fromDay = format(addDays(opts.from, -1), "yyyy-MM-dd");
  const toDay = format(addDays(opts.from, opts.days + 1), "yyyy-MM-dd");
  const [booked, waiting, blocks] = await Promise.all([
    tx
      .select({ s: jobs.startsAt, e: jobs.endsAt, lat: addresses.lat, lng: addresses.lng })
      .from(jobs)
      .leftJoin(addresses, eq(addresses.id, jobs.addressId))
      .where(and(eq(jobs.organizationId, organizationId), isNull(jobs.deletedAt), inArray(jobs.status, ["scheduled", "rescheduled", "en_route", "started"]), lt(jobs.startsAt, to), gt(jobs.endsAt, opts.from))),
    tx
      .select({ s: jobs.requestedStart, e: jobs.requestedEnd })
      .from(jobs)
      .where(and(eq(jobs.organizationId, organizationId), isNull(jobs.deletedAt), eq(jobs.onlineRequestStatus, "pending"), eq(jobs.status, "unscheduled"), lt(jobs.requestedStart, to), gt(jobs.requestedEnd, opts.from))),
    tx
      .select({ dateFrom: bookingBlocks.dateFrom, dateTo: bookingBlocks.dateTo, startMinute: bookingBlocks.startMinute, endMinute: bookingBlocks.endMinute })
      .from(bookingBlocks)
      .where(and(eq(bookingBlocks.organizationId, organizationId), lte(bookingBlocks.dateFrom, toDay), gte(bookingBlocks.dateTo, fromDay))),
  ]);
  const busy = [...booked, ...waiting].filter((b): b is { s: Date; e: Date } => !!b.s && !!b.e);
  const buffer = rules.settings.defaultTravelBufferMinutes ?? 0;
  // When the jobs close to this customer are, per day, so the windows beside them can be offered first.
  const nearBy = new Map<string, number[]>();
  const near = opts.near;
  if (near) {
    for (const b of booked) {
      if (!b.s || b.lat == null || b.lng == null || haversineKm(near, { lat: b.lat, lng: b.lng }) > NEARBY_KM) continue;
      const k = format(new TZDate(b.s.getTime(), rules.timezone), "yyyy-MM-dd");
      nearBy.set(k, [...(nearBy.get(k) ?? []), b.s.getTime()]);
    }
  }
  const out: { date: string; open: number[]; offered: number; nearTimes: number[] }[] = [];
  for (let d = 0; d < opts.days; d++) {
    const dayStart = new TZDate(opts.from.getTime(), rules.timezone);
    dayStart.setDate(dayStart.getDate() + d);
    dayStart.setHours(0, 0, 0, 0);
    const date = format(dayStart, "yyyy-MM-dd");
    const hours = rules.businessHours[DAY_KEYS[dayStart.getDay()]];
    if (!hours || rules.holidays.has(date)) continue;
    const open: number[] = [];
    let offered = 0;
    // A window has to fit the job and still end before closing.
    const span = Math.max(windowMinutes, opts.durationMinutes);
    for (let m = toMin(hours.open); m + span <= toMin(hours.close); m += windowMinutes) {
      const start = new TZDate(dayStart.getTime(), rules.timezone);
      start.setHours(Math.floor(m / 60), m % 60, 0, 0);
      const s = new Date(start.getTime());
      const e = addMinutes(s, opts.durationMinutes);
      // Windows run end to end from opening time, so they needn't sit on the business's booking steps.
      if (checkBookingWindow(rules, s, e, { now, minNoticeHours: opts.minNoticeHours }).some((p) => p.code !== "MISALIGNED")) continue;
      offered++;
      if (isBlocked(blocks, date, m, m + windowMinutes)) continue;
      const overlapping = busy.filter((b) => b.s < addMinutes(e, buffer) && b.e > addMinutes(s, -buffer)).length;
      if (overlapping < capacity) open.push(s.getTime());
    }
    // Days that can't be booked at all by the rules (too soon, already past) are left off rather than shown as full.
    if (offered || open.length) out.push({ date, open, offered, nearTimes: nearBy.get(date) ?? [] });
  }
  return { windowMinutes, maxPerDay: onlineBookingRules(rules.settings).maxPerDay, days: out };
}

/**
 * What a customer sees when picking a time: for each bookable day, at most the business's cap of arrival windows, or
 * "fully booked". The cap is for display. Every open window can still be booked, but it's never listed.
 */
export async function onlineBookingDays(tx: Tx, organizationId: string, opts: { from: Date; days: number; durationMinutes: number; minNoticeHours?: number | null; now?: Date; near?: LatLng | null }): Promise<{ windowMinutes: number; days: OnlineDay[] }> {
  const r = await openWindows(tx, organizationId, opts);
  return {
    windowMinutes: r.windowMinutes,
    days: r.days.map((d) => {
      const slots = pickWindows(d.open, r.maxPerDay, r.windowMinutes * 60_000, d.nearTimes).map((ms) => new Date(ms).toISOString());
      return { date: d.date, state: slots.length ? "open" : "full", slots, ...(slots.length && d.nearTimes.length ? { nearby: true } : {}) };
    }),
  };
}

/**
 * Re-checks, inside the request's transaction, that the window the customer picked is still bookable: a real window, not
 * blocked, within the rules, and with nobody else holding it. Requests for the same business are handled one at a time.
 */
export async function assertOnlineWindowOpen(tx: Tx, organizationId: string, start: Date, durationMinutes: number, minNoticeHours?: number | null) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"selfbook:" + organizationId}))`);
  const r = await openWindows(tx, organizationId, { from: start, days: 1, durationMinutes, minNoticeHours });
  return r.days.some((d) => d.open.includes(start.getTime()));
}

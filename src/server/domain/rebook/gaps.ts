import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { addresses, jobAssignments, jobs } from "@/server/db/schema";
import { query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { bookedStretch, type WxView } from "../weather";
import { formatInTz } from "@/lib/dates";
import { fillGaps, type GapCustomer, type GapRoute } from "@/lib/gap-fill";
import { byPerson, hasPin } from "@/lib/route-day";
import type { SlotWeather } from "@/lib/weather-plan";
import { listDueForService, type DueCustomer } from ".";

/**
 * "On the way": customers due for service whose house is close to a route already booked, each with a free slot on
 * that route. Read-only: it books nothing and sends nothing; the page links to the booking form and the owner's own
 * phone.
 */

export type GapSuggestion = {
  customer: DueCustomer;
  day: string;
  start: Date;
  /** How long the visit is planned for: their last visit's booked length. */
  minutes: number;
  /** Whose route it joins; null when it joins jobs nobody's assigned to. */
  person: { id: string; name: string } | null;
  weather: SlotWeather;
  view: WxView | null;
  /** Extra driving to fit them in, km by road (roughly). */
  detourKm: number;
  /** The closest job already booked on that route. */
  near: { id: string; number: number; customerName: string; km: number };
};

/** A visit's length as the booking form offers it: whole half hours, from 30 minutes to 16 hours. */
function visitLength(start: Date | null, end: Date | null): number {
  const mins = start && end ? (end.getTime() - start.getTime()) / 60_000 : 0;
  return mins > 0 ? Math.min(960, Math.max(30, Math.ceil(mins / 30) * 30)) : 120;
}

const tenth = (km: number) => Math.round(km * 10) / 10;

type DueList = Awaited<ReturnType<typeof listDueForService>>;

/**
 * Due customers who fit around the routes booked over the next ten days: a free slot on a route that passes close
 * by, with good weather where the forecast reaches, on the route of whoever did their last visit when that's about
 * as good. Overdue customers are placed first, then due, then soon, the biggest usual jobs first in each. `day` keeps
 * to one day's routes, for the route planner; `due` reuses a Due for service list the page is already loading.
 * Empty for anyone who can't see jobs, customers and the calendar.
 */
export async function gapSuggestions(actor: Actor, opts: { day?: string; due?: Promise<DueList> } = {}): Promise<GapSuggestion[]> {
  if (!can(actor, "jobs.view") || !can(actor, "customers.view") || !can(actor, "calendar.view")) return [];
  const [due, stretch] = await Promise.all([opts.due ?? listDueForService(actor), bookedStretch(actor)]);
  const list = [...due.groups.overdue, ...due.groups.due, ...due.groups.soon];
  if (!list.length || !stretch.rows.length) return [];

  const lastIds = list.map((c) => c.lastJobId);
  const [lastJobs, pinned, assigned] = await query(actor, null, (tx) =>
    Promise.all([
      tx
        .select({ id: jobs.id, startsAt: jobs.startsAt, endsAt: jobs.endsAt, lat: addresses.lat, lng: addresses.lng })
        .from(jobs)
        .leftJoin(addresses, and(eq(addresses.id, jobs.addressId), isNull(addresses.deletedAt)))
        .where(and(eq(jobs.organizationId, actor.organizationId), inArray(jobs.id, lastIds))),
      tx
        .select({ customerId: addresses.customerId, lat: addresses.lat, lng: addresses.lng })
        .from(addresses)
        .where(
          and(
            eq(addresses.organizationId, actor.organizationId),
            inArray(
              addresses.customerId,
              list.map((c) => c.id),
            ),
            isNull(addresses.deletedAt),
            isNotNull(addresses.lat),
            isNotNull(addresses.lng),
          ),
        )
        .orderBy(desc(addresses.isPrimary), asc(addresses.createdAt)),
      tx
        .select({ jobId: jobAssignments.jobId, userId: jobAssignments.userId })
        .from(jobAssignments)
        .where(and(eq(jobAssignments.organizationId, actor.organizationId), inArray(jobAssignments.jobId, lastIds), eq(jobAssignments.active, true))),
    ]),
  );

  // Where the next visit would be: the last visit's address (Book again starts from it), else their main address.
  const lastById = new Map(lastJobs.map((j) => [j.id, j]));
  const homeOf = new Map<string, { lat: number; lng: number }>();
  for (const a of pinned) if (!homeOf.has(a.customerId) && a.lat != null && a.lng != null) homeOf.set(a.customerId, { lat: a.lat, lng: a.lng });
  const peopleOf = new Map<string, string[]>();
  for (const a of assigned) peopleOf.set(a.jobId, [...(peopleOf.get(a.jobId) ?? []), a.userId]);
  const customers: GapCustomer[] = [];
  for (const c of list) {
    const last = lastById.get(c.lastJobId);
    const pin = last?.lat != null && last.lng != null ? { lat: last.lat, lng: last.lng } : homeOf.get(c.id);
    if (!pin) continue;
    customers.push({ id: c.id, ...pin, minutes: visitLength(last?.startsAt ?? null, last?.endsAt ?? null), people: peopleOf.get(c.lastJobId) ?? [] });
  }
  if (!customers.length) return [];

  // Each open day's routes: one per person, plus the jobs nobody's on, measured against the business's capacity.
  const open = new Map(stretch.days.map((d) => [d.day, d]));
  const byDay = new Map<string, typeof stretch.rows>();
  for (const r of stretch.rows) {
    if (!r.startsAt || !r.endsAt) continue;
    const day = formatInTz(r.startsAt, stretch.tz, "yyyy-MM-dd");
    if (!open.has(day) || (opts.day && day !== opts.day)) continue;
    byDay.set(day, [...(byDay.get(day) ?? []), r]);
  }
  const span = (r: (typeof stretch.rows)[number]) => ({ s: r.startsAt!.getTime(), e: r.endsAt!.getTime() });
  const routes: GapRoute[] = [];
  for (const [day, rows] of byDay) {
    const hours = open.get(day)!;
    for (const g of byPerson(rows)) {
      routes.push({
        day,
        personId: g.person?.id ?? null,
        open: hours.open,
        close: hours.close,
        stops: g.jobs.filter(hasPin).map((r) => ({ id: r.id, lat: r.lat, lng: r.lng, ...span(r) })),
        busy: (g.person ? g.jobs : rows).map(span),
        capacity: g.person ? 1 : stretch.capacity,
      });
    }
  }

  const fits = fillGaps({
    tz: stretch.tz,
    step: stretch.step,
    buffer: stretch.buffer,
    notBefore: stretch.notBefore,
    routes,
    customers,
    weather: stretch.weather,
  });

  const rowById = new Map(stretch.rows.map((r) => [r.id, r]));
  const dueById = new Map(list.map((c) => [c.id, c]));
  const spotById = new Map(customers.map((c) => [c.id, c]));
  const names = new Map(stretch.rows.flatMap((r) => r.assignees.map((a) => [a.id, a.name] as const)));
  return fits
    .map((f) => {
      const near = rowById.get(f.near.id)!;
      return {
        customer: dueById.get(f.customerId)!,
        day: f.day,
        start: new Date(f.start),
        minutes: f.minutes,
        person: f.personId ? { id: f.personId, name: names.get(f.personId) ?? "" } : null,
        weather: f.weather,
        view: stretch.kit.slot(spotById.get(f.customerId), f.start, f.start + f.minutes * 60_000),
        detourKm: tenth(f.detourKm),
        near: { id: near.id, number: near.number, customerName: near.customerName, km: tenth(f.near.km) },
      };
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

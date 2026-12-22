import { describe, expect, it } from "vitest";
import { addDays } from "date-fns";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { jobs } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { calendarJobs, createJob, listJobs, routeJobs } from "@/server/domain/jobs";
import { byPerson, planDay } from "@/lib/route-day";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

type Actor = Awaited<ReturnType<typeof createOrgWithOwner>>["actor"];
const HOUR = 3_600_000;

async function customer(actor: Actor, firstName: string, address: { line1: string; lat?: number; lng?: number }) {
  const c = await createCustomer(actor, { firstName, lastName: "Route", address: { ...address, city: "Charlottetown", province: "PE" } });
  if (!c.ok) throw new Error(c.error.message);
  return c.data.id;
}

async function job(actor: Actor, customerId: string, at: Date | null, assigneeIds: string[] = []) {
  const j = await createJob(actor, {
    customerId,
    items: [{ name: "House wash", quantity: 1, unitPriceCents: 20000, taxRateBps: 0, durationMinutes: 60 }],
    startsAt: at?.toISOString() ?? null,
    assigneeIds,
  });
  if (!j.ok) throw new Error(j.error.message);
  return j.data.id;
}

async function eventCount(orgId: string) {
  const [{ n }] = await systemDb().execute<{ n: number }>(sql`select count(*)::int as n from domain_events where organization_id = ${orgId}`);
  return Number(n);
}

describe("map pins on job lists", () => {
  it("lists a job with its address's latitude and longitude, and nulls when the address has no pin", async () => {
    const { actor } = await createOrgWithOwner("Pin Washes");
    const pinned = await customer(actor, "Pinned", { line1: "12 Water St", lat: 46.2335, lng: -63.1268 });
    const typed = await customer(actor, "Typed", { line1: "4 Queen St" });
    const at = businessSlot();
    const a = await job(actor, pinned, at);
    const b = await job(actor, typed, new Date(at.getTime() + 2 * HOUR));

    const list = await listJobs(actor);
    const row = (id: string) => list.rows.find((r) => r.id === id)!;
    expect(row(a)).toMatchObject({ address: "12 Water St, Charlottetown", lat: 46.2335, lng: -63.1268 });
    expect(row(b)).toMatchObject({ address: "4 Queen St, Charlottetown", lat: null, lng: null });
    expect(typeof row(a).lat).toBe("number");

    // The calendar uses the same row shape.
    const cal = await calendarJobs(actor, addDays(at, -1), addDays(at, 1));
    expect(cal.scheduled.find((r) => r.id === a)).toMatchObject({ lat: 46.2335, lng: -63.1268 });
  });
});

describe("route planner jobs", () => {
  it("gives the day's jobs still to drive to, in booked order, only to people who may see them, and changes nothing", async () => {
    const { actor, organizationId } = await createOrgWithOwner("Route Washes");
    const tech = await addMember(actor, "technician", "Tara Tech");
    const at = businessSlot(3, 9);
    const dayStart = new Date(at.getTime() - 9 * HOUR); // midnight that day, Halifax time
    const east = await customer(actor, "East", { line1: "1 East St", lat: 46.2382, lng: -63.12 });
    const west = await customer(actor, "West", { line1: "9 West St", lat: 46.2382, lng: -63.3 });
    const mid = await customer(actor, "Mid", { line1: "5 Mid St", lat: 46.2382, lng: -63.2 });
    const nopin = await customer(actor, "Nopin", { line1: "7 Lost Lane" });

    // Tara's day is booked east, west, middle: a zig-zag.
    const t1 = await job(actor, east, at, [tech.user.id]);
    const t2 = await job(actor, west, new Date(at.getTime() + 2 * HOUR), [tech.user.id]);
    const t3 = await job(actor, mid, new Date(at.getTime() + 4 * HOUR), [tech.user.id]);
    const open = await job(actor, nopin, new Date(at.getTime() + HOUR));
    // Left out: finished, cancelled, the next day, and not booked yet.
    const done = await job(actor, mid, new Date(at.getTime() + 6 * HOUR));
    const cancelled = await job(actor, east, new Date(at.getTime() + 7 * HOUR));
    await systemDb().update(jobs).set({ status: "completed", completedAt: new Date() }).where(eq(jobs.id, done));
    await systemDb().update(jobs).set({ status: "cancelled" }).where(eq(jobs.id, cancelled));
    await job(actor, east, businessSlot(9)); // another working day, whatever holidays are near
    await job(actor, west, null);

    const before = await eventCount(organizationId);
    const [updatedBefore] = await systemDb().select({ at: sql<string>`max(${jobs.updatedAt})::text` }).from(jobs).where(eq(jobs.organizationId, organizationId));

    const rows = await routeJobs(actor, dayStart, addDays(dayStart, 1));
    expect(rows.map((r) => r.id)).toEqual([t1, open, t2, t3]);
    expect(rows.find((r) => r.id === t2)).toMatchObject({ lat: 46.2382, lng: -63.3, customerName: "West Route" });

    // Grouped by person and planned, Tara drives east to west and the unassigned job has no pin.
    const groups = byPerson(rows).map((g) => ({ name: g.person?.name ?? "Unassigned", route: planDay(g.jobs) }));
    expect(groups.map((g) => g.name)).toEqual(["Tara Tech", "Unassigned"]);
    const tara = groups[0].route;
    expect(["East,Mid,West", "West,Mid,East"]).toContain(tara.stops.map((s) => s.job.customerName.split(" ")[0]).join(","));
    expect(tara.savedKm).toBeGreaterThan(1);
    expect(tara.links).toHaveLength(1);
    expect(groups[1].route.stops).toEqual([]);
    expect(groups[1].route.unpinned.map((j) => j.id)).toEqual([open]);

    // A technician only gets their own jobs.
    const theirs = await routeJobs(tech.actor, dayStart, addDays(dayStart, 1));
    expect(theirs.map((r) => r.id)).toEqual([t1, t2, t3]);

    // Reading a route writes nothing.
    expect(await eventCount(organizationId)).toBe(before);
    const [updatedAfter] = await systemDb().select({ at: sql<string>`max(${jobs.updatedAt})::text` }).from(jobs).where(eq(jobs.organizationId, organizationId));
    expect(updatedAfter.at).toBe(updatedBefore.at);
  });

  it("is for people who can see the calendar, and never shows another business's jobs", async () => {
    const { actor } = await createOrgWithOwner("Route One");
    const other = await createOrgWithOwner("Route Two");
    const at = businessSlot();
    const theirs = await customer(other.actor, "Theirs", { line1: "3 Other St", lat: 46.2, lng: -63.2 });
    await job(other.actor, theirs, at);
    const dayStart = new Date(at.getTime() - 10 * HOUR);
    expect(await routeJobs(actor, dayStart, addDays(dayStart, 1))).toEqual([]);
    expect((await routeJobs(other.actor, dayStart, addDays(dayStart, 1))).length).toBe(1);
    const noCalendar = { ...actor, permissions: ["customers.view"] };
    await expect(routeJobs(noCalendar, dayStart, addDays(dayStart, 1))).rejects.toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { jobAssignments, jobs } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { gapSuggestions } from "@/server/domain/rebook/gaps";
import { formatInTz } from "@/lib/dates";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

type Actor = Awaited<ReturnType<typeof createOrgWithOwner>>["actor"];
const DAY = 86_400_000;
const HOUR = 3_600_000;

let phoneSeq = 300;
async function customer(actor: Actor, firstName: string, address: { line1: string; lat?: number; lng?: number }) {
  const phone = `902-555-${String(phoneSeq++).padStart(4, "0")}`;
  const c = await createCustomer(actor, { firstName, lastName: "Gap", phone, address: { ...address, city: "Charlottetown", province: "PE" } });
  if (!c.ok) throw new Error(c.error.message);
  return c.data.id;
}

/** A finished 90-minute visit some days ago, by `who`. Written straight to the tables so no messages are involved. */
async function pastVisit(actor: Actor, customerId: string, daysAgo: number, who?: string) {
  const j = await createJob(actor, { customerId, title: "Window cleaning", items: [{ name: "Window cleaning", quantity: 1, unitPriceCents: 20000, taxRateBps: 0 }] });
  if (!j.ok) throw new Error(j.error.message);
  const at = new Date(Date.now() - daysAgo * DAY);
  await systemDb()
    .update(jobs)
    .set({ status: "completed", startsAt: new Date(at.getTime() - 1.5 * HOUR), endsAt: at, completedAt: at })
    .where(eq(jobs.id, j.data.id));
  if (who) await systemDb().insert(jobAssignments).values({ organizationId: actor.organizationId, jobId: j.data.id, userId: who });
  return j.data.id;
}

async function messagesSent(orgId: string) {
  const [{ n }] = await systemDb().execute<{ n: number }>(
    sql`select ((select count(*) from outbound_emails where organization_id = ${orgId}) + (select count(*) from messages where organization_id = ${orgId} and direction = 'outbound'))::int as n`,
  );
  return Number(n);
}

describe("on the way", () => {
  it("suggests a free slot on a booked route for due customers close by, and nobody else", async () => {
    const { actor, organizationId } = await createOrgWithOwner("Gap Washes");
    const tara = await addMember(actor, "technician", "Tara Tech");

    // Tara's booked at 1 King St at 9.
    const booked = await customer(actor, "Booked", { line1: "1 King St", lat: 46.2382, lng: -63.1311 });
    const at = businessSlot(3, 9);
    const j = await createJob(actor, {
      customerId: booked,
      items: [{ name: "House wash", quantity: 1, unitPriceCents: 20000, taxRateBps: 0, durationMinutes: 60 }],
      startsAt: at.toISOString(),
      assigneeIds: [tara.user.id],
    });
    if (!j.ok) throw new Error(j.error.message);
    const [bookedJob] = await systemDb().select().from(jobs).where(eq(jobs.id, j.data.id));

    // Due a year on: one a few doors down (Tara did their last visit), one in Summerside, one with no map pin.
    const nextdoor = await customer(actor, "Nextdoor", { line1: "5 King St", lat: 46.2386, lng: -63.1318 });
    const last = await pastVisit(actor, nextdoor, 380, tara.user.id);
    const faraway = await customer(actor, "Faraway", { line1: "9 Water St", lat: 46.395, lng: -63.79 });
    await pastVisit(actor, faraway, 380);
    const nopin = await customer(actor, "Nopin", { line1: "7 Lost Lane" });
    await pastVisit(actor, nopin, 380);
    const sent = await messagesSent(organizationId);

    const gaps = await gapSuggestions(actor);
    expect(gaps.map((g) => g.customer.name)).toEqual(["Nextdoor Gap"]);
    const [g] = gaps;
    expect(g.customer.id).toBe(nextdoor);
    expect(g.customer.lastJobId).toBe(last);
    expect(g.person).toEqual({ id: tara.user.id, name: "Tara Tech" });
    expect(g.near).toMatchObject({ id: j.data.id, customerName: "Booked Gap" });
    expect(g.near.km).toBeLessThan(0.5);
    expect(g.detourKm).toBeLessThan(1);
    // The last visit's length, after Tara's 9 o'clock and on the same day.
    expect(g.minutes).toBe(90);
    expect(g.start.getTime()).toBeGreaterThanOrEqual(bookedJob.endsAt!.getTime());
    expect(g.day).toBe(formatInTz(at, "America/Halifax", "yyyy-MM-dd"));
    expect(formatInTz(g.start, "America/Halifax", "yyyy-MM-dd")).toBe(g.day);
    // Tests read no forecasts, so the slot's weather isn't known.
    expect(g.weather).toBe("unknown");
    expect(g.view).toBeNull();

    // The route planner asks for one day at a time.
    expect((await gapSuggestions(actor, { day: g.day })).map((x) => x.customer.id)).toEqual([nextdoor]);
    expect(await gapSuggestions(actor, { day: formatInTz(new Date(at.getTime() + DAY), "America/Halifax", "yyyy-MM-dd") })).toEqual([]);

    // Technicians don't see customers due for service.
    expect(await gapSuggestions(tara.actor)).toEqual([]);

    // Once they're booked, they're no longer due, so no longer suggested.
    const rebooked = await createJob(actor, {
      customerId: nextdoor,
      items: [{ name: "Window cleaning", quantity: 1, unitPriceCents: 20000, taxRateBps: 0, durationMinutes: 90 }],
      startsAt: g.start.toISOString(),
      assigneeIds: [tara.user.id],
    });
    expect(rebooked.ok).toBe(true);
    expect(await gapSuggestions(actor)).toEqual([]);

    // Suggesting never contacts anyone.
    expect(await messagesSent(organizationId)).toBe(sent);
  });
});

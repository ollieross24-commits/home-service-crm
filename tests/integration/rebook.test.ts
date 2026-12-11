import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, jobs, servicePlans } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { customerRebook, hideFromDue, listDueForService, listHiddenFromDue, setRebookDefault, showInDue } from "@/server/domain/rebook";
import { DomainError } from "@/server/domain/_core/errors";
import { addMember, businessSlot, createOrgWithOwner } from "../support/factories";

const DAY = 86_400_000;
type Actor = Awaited<ReturnType<typeof createOrgWithOwner>>["actor"];

let phoneSeq = 100;
async function customer(actor: Actor, firstName: string) {
  const phone = `902-555-${String(phoneSeq++).padStart(4, "0")}`;
  const c = await createCustomer(actor, { firstName, lastName: "Test", phone, email: `${firstName.toLowerCase()}@example.com` });
  if (!c.ok) throw new Error(c.error.message);
  return c.data.id;
}

/** A finished visit some days ago. Written straight to the table so no events (or messages) are involved. */
async function pastVisit(actor: Actor, customerId: string, daysAgo: number, cents = 20000, title = "Window cleaning") {
  const j = await createJob(actor, { customerId, title, items: [{ name: title, quantity: 1, unitPriceCents: cents, taxRateBps: 0 }] });
  if (!j.ok) throw new Error(j.error.message);
  const at = new Date(Date.now() - daysAgo * DAY);
  const began = new Date(at.getTime() - 2 * 3_600_000);
  await systemDb().update(jobs).set({ status: "completed", startsAt: began, endsAt: at, completedAt: at }).where(eq(jobs.id, j.data.id));
  return j.data.id;
}

async function messagesSent(orgId: string) {
  const [{ n }] = await systemDb().execute<{ n: number }>(
    sql`select ((select count(*) from outbound_emails where organization_id = ${orgId}) + (select count(*) from messages where organization_id = ${orgId} and direction = 'outbound'))::int as n`,
  );
  return Number(n);
}

describe("due for service", () => {
  it("learns each customer's cadence, groups them and leaves out booked, recent and lost customers", async () => {
    const { actor, organizationId } = await createOrgWithOwner("Rebook Washes");
    const regular = await customer(actor, "Regular"); // every ~180 days, last 190 days ago: due
    await pastVisit(actor, regular, 370, 30000);
    const lastRegular = await pastVisit(actor, regular, 190, 30000, "Spring wash");
    const once = await customer(actor, "Once"); // one visit 380 days ago with the yearly default: due
    await pastVisit(actor, once, 380, 15000);
    const split = await customer(actor, "Split"); // one visit split over two days, 350 days ago: coming up
    await pastVisit(actor, split, 352, 10000);
    await pastVisit(actor, split, 350, 10000);
    const booked = await customer(actor, "Booked"); // due, but already has a job booked: left out
    await pastVisit(actor, booked, 370);
    await pastVisit(actor, booked, 190);
    const next = await createJob(actor, { customerId: booked, items: [{ name: "Wash", quantity: 1, unitPriceCents: 100, taxRateBps: 0 }], startsAt: businessSlot().toISOString() });
    expect(next.ok).toBe(true);
    const recent = await customer(actor, "Recent"); // seen 20 days ago: not due
    await pastVisit(actor, recent, 20);
    const lost = await customer(actor, "Lost"); // last seen over three years ago: gone
    await pastVisit(actor, lost, 2000);

    const d = await listDueForService(actor);
    const names = (k: "due" | "overdue" | "soon") => d.groups[k].map((c) => c.name).sort();
    expect(names("due")).toEqual(["Once Test", "Regular Test"]);
    expect(names("overdue")).toEqual([]);
    expect(names("soon")).toEqual(["Split Test"]);
    const r = d.groups.due.find((c) => c.id === regular)!;
    expect(r.everyDays).toBe(180);
    expect(r.learned).toBe(true);
    expect(r.lastJobId).toBe(lastRegular);
    expect(r.lastTitle).toBe("Spring wash");
    expect(r.avgCents).toBe(30000);
    expect(r.daysPastDue).toBe(10);
    const o = d.groups.due.find((c) => c.id === once)!;
    expect(o.learned).toBe(false);
    expect(o.everyDays).toBe(365);
    // Most valuable first, and the headline adds up what due customers usually spend.
    expect(d.groups.due[0].id).toBe(regular);
    expect(d.waitingCents).toBe(45000);
    expect(d.count).toBe(2);

    // A shorter default moves both customers without a repeat visit into overdue, bigger spender first.
    expect((await setRebookDefault(actor, { days: 182 })).ok).toBe(true);
    const d2 = await listDueForService(actor);
    expect(d2.groups.overdue.map((c) => c.id)).toEqual([once, split]);
    expect(d2.defaultDays).toBe(182);

    // Snoozing hides them until the date; showing them again brings them back.
    expect((await hideFromDue(actor, { customerId: regular, months: 1 })).ok).toBe(true);
    expect((await listDueForService(actor)).groups.due.map((c) => c.id)).not.toContain(regular);
    expect((await listHiddenFromDue(actor)).map((h) => h.id)).toEqual([regular]);
    expect((await showInDue(actor, { customerId: regular })).ok).toBe(true);
    expect((await listDueForService(actor)).groups.due.map((c) => c.id)).toContain(regular);
    expect((await hideFromDue(actor, { customerId: once, months: "never" })).ok).toBe(true);
    expect((await listDueForService(actor)).count).toBe(2);

    // None of this contacts anyone.
    expect(await messagesSent(organizationId)).toBe(0);
  });

  it("is for people who can see every job, and can't touch another business's customers", async () => {
    const { actor } = await createOrgWithOwner("Rebook Two");
    const tech = await addMember(actor, "technician", "Tina Tech");
    await expect(listDueForService(tech.actor)).rejects.toBeInstanceOf(DomainError);
    const other = await createOrgWithOwner("Someone Else");
    const theirs = await customer(other.actor, "Theirs");
    const r = await hideFromDue(actor, { customerId: theirs, months: 3 });
    expect(r.ok).toBe(false);
  });
});

describe("a customer's next service", () => {
  const item = [{ name: "Wash", quantity: 1, unitPriceCents: 100, taxRateBps: 0 }];

  it("is nothing without a finished visit, for an archived customer, or for people who can't see every job", async () => {
    const { actor } = await createOrgWithOwner("Next Service One");
    const fresh = await customer(actor, "Fresh");
    expect(await customerRebook(actor, fresh)).toBeNull();
    await pastVisit(actor, fresh, 190);
    expect(await customerRebook(actor, fresh)).not.toBeNull();
    const tech = await addMember(actor, "technician", "Tina Tech");
    expect(await customerRebook(tech.actor, fresh)).toBeNull();
    expect(await customerRebook(actor, "not-a-customer")).toBeNull();
    const other = await createOrgWithOwner("Next Service Elsewhere");
    expect(await customerRebook(other.actor, fresh)).toBeNull();
    await systemDb().update(customers).set({ archivedAt: new Date() }).where(eq(customers.id, fresh));
    expect(await customerRebook(actor, fresh)).toBeNull();
  });

  it("says when they're due, booked, on a plan or hidden, and contacts nobody", async () => {
    const { actor, organizationId } = await createOrgWithOwner("Next Service Two");
    const id = await customer(actor, "Cycle");
    await pastVisit(actor, id, 370, 30000);
    const last = await pastVisit(actor, id, 190, 30000, "Spring wash");
    const due = await customerRebook(actor, id);
    expect(due).toMatchObject({ visits: 2, lastJobId: last, everyDays: 180, learned: true, daysPastDue: 10, bucket: "due", lost: false, next: null, onPlan: false, hiddenUntil: null, neverBack: false });

    // A job with no date yet counts as booked; one on the calendar comes first.
    const loose = await createJob(actor, { customerId: id, items: item });
    if (!loose.ok) throw new Error(loose.error.message);
    expect((await customerRebook(actor, id))?.next).toEqual({ jobId: loose.data.id, at: null });
    const slot = businessSlot();
    const booked = await createJob(actor, { customerId: id, items: item, startsAt: slot.toISOString() });
    if (!booked.ok) throw new Error(booked.error.message);
    const withDate = await customerRebook(actor, id);
    expect(withDate?.next?.jobId).toBe(booked.data.id);
    expect(withDate?.next?.at?.getTime()).toBe(slot.getTime());
    await systemDb().update(jobs).set({ deletedAt: new Date() }).where(inArray(jobs.id, [loose.data.id, booked.data.id]));
    expect((await customerRebook(actor, id))?.next).toBeNull();

    // A live plan takes care of their visits; a cancelled one doesn't.
    const [plan] = await systemDb()
      .insert(servicePlans)
      .values({ organizationId, number: 1, customerId: id, name: "Yearly wash", status: "active", frequency: "annually", startDate: "2026-01-01", endDate: "2027-01-01", publicToken: randomUUID() })
      .returning({ id: servicePlans.id });
    expect((await customerRebook(actor, id))?.onPlan).toBe(true);
    await systemDb().update(servicePlans).set({ status: "cancelled" }).where(eq(servicePlans.id, plan.id));
    expect((await customerRebook(actor, id))?.onPlan).toBe(false);

    // Snoozed until a date, or not coming back, until someone puts them back.
    expect((await hideFromDue(actor, { customerId: id, months: 3 })).ok).toBe(true);
    const snoozed = await customerRebook(actor, id);
    expect(snoozed?.hiddenUntil?.getTime()).toBeGreaterThan(Date.now() + 80 * DAY);
    expect(snoozed?.neverBack).toBe(false);
    expect((await hideFromDue(actor, { customerId: id, months: "never" })).ok).toBe(true);
    expect((await customerRebook(actor, id))?.neverBack).toBe(true);
    expect((await showInDue(actor, { customerId: id })).ok).toBe(true);
    expect((await customerRebook(actor, id))?.hiddenUntil).toBeNull();

    // One visit uses the business's default; over three years without one and they're gone quiet.
    const once = await customer(actor, "Once");
    await pastVisit(actor, once, 380);
    expect(await customerRebook(actor, once)).toMatchObject({ visits: 1, everyDays: 365, learned: false, daysPastDue: 15, bucket: "due" });
    const gone = await customer(actor, "Gone");
    await pastVisit(actor, gone, 2000);
    expect((await customerRebook(actor, gone))?.lost).toBe(true);

    expect(await messagesSent(organizationId)).toBe(0);
  });
});

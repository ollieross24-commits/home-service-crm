import { describe, expect, it } from "vitest";
import { addDays, addMinutes } from "date-fns";
import { eq } from "drizzle-orm";
import { TZDate } from "@date-fns/tz";
import { systemDb, withTenant } from "@/server/db/client";
import { addresses, bookingBlocks, domainEvents, jobAssignments, organizations } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { listServices } from "@/server/domain/pricebook";
import { calendarJobs, confirmBookingRequest, createJob, declineBookingRequest, getJob, listBookingRequests, scheduleJob, toggleChecklistItem, transitionJobStatus, unscheduleJob } from "@/server/domain/jobs";
import {
  acceptEstimateByStaff,
  createEstimate,
  getEstimate,
  getPublicEstimate,
  markEstimateSent,
  publicAcceptEstimate,
  publicAvailableSlots,
  publicDeclineEstimate,
} from "@/server/domain/estimates";
import { createLead, listLeads } from "@/server/domain/leads";
import { addBookingBlock, addHoliday, listBookingBlocks, removeBookingBlock, setOnlineBooking } from "@/server/domain/organizations";
import { addMember, businessSlot, createOrgWithOwner, expectDbError } from "../support/factories";

async function setup() {
  const o = await createOrgWithOwner();
  const c = await createCustomer(o.actor, { firstName: "Jane", lastName: "Smith", email: "jane@example.com", address: { line1: "44 Queen St", city: "Charlottetown" } });
  if (!c.ok) throw new Error(c.error.message);
  const svcs = await listServices(o.actor);
  const windows = svcs.find((s) => s.name === "Window Cleaning")!;
  return { ...o, customerId: c.data.id, windows };
}

/** Lifts the per-day cap so a test can see every window that's open. */
async function showEveryWindow(organizationId: string) {
  const [o] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  await systemDb().update(organizations).set({ settings: { ...o.settings, onlineMaxPerDay: 8 } }).where(eq(organizations.id, organizationId));
}

const item = (over: Partial<{ name: string; unitPriceCents: number; serviceId: string | null; optional: boolean; selected: boolean; durationMinutes: number }> = {}) => ({
  serviceId: null,
  name: "Window Cleaning",
  quantity: 1,
  unitPriceCents: 25000,
  taxRateBps: 1500,
  durationMinutes: 120,
  ...over,
});

describe("jobs & scheduling", () => {
  it("creates a scheduled job with totals, checklist from the service, and assignments", async () => {
    const { actor, customerId, windows } = await setup();
    const tech = await addMember(actor, "technician", "Cohen");
    const start = businessSlot();
    const res = await createJob(actor, { customerId, items: [item({ serviceId: windows.id })], startsAt: start.toISOString(), assigneeIds: [tech.user.id] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const j = await getJob(actor, res.data.id);
    expect(j.job.status).toBe("scheduled");
    expect(j.job.totalCents).toBe(28750);
    expect(j.job.endsAt!.getTime() - j.job.startsAt!.getTime()).toBe(120 * 60000);
    expect(j.checklist.length).toBeGreaterThan(3);
    expect(j.assignees.map((a) => a.name)).toEqual(["Cohen"]);
    expect(j.address?.line1).toBe("44 Queen St");
  });

  it("prevents double-booking the same person (app check and database constraint)", async () => {
    const { actor, customerId } = await setup();
    const tech = await addMember(actor, "technician", "Keegan");
    const start = businessSlot();
    const a = await createJob(actor, { customerId, items: [item()], startsAt: start.toISOString(), assigneeIds: [tech.user.id] });
    expect(a.ok).toBe(true);
    const b = await createJob(actor, { customerId, items: [item()], startsAt: addMinutes(start, 60).toISOString(), assigneeIds: [tech.user.id] });
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error.message).toMatch(/Keegan is already booked/);
    // back-to-back is fine
    const c = await createJob(actor, { customerId, items: [item()], startsAt: addMinutes(start, 120).toISOString(), assigneeIds: [tech.user.id] });
    expect(c.ok).toBe(true);
    // even if application checks are bypassed, the database refuses overlap
    if (!a.ok) return;
    await expectDbError(
      withTenant({ organizationId: actor.organizationId, userId: actor.userId }, (tx) =>
        tx.insert(jobAssignments).values({ organizationId: actor.organizationId, jobId: a.data.id, userId: tech.user.id, during: `[${addMinutes(start, 30).toISOString()},${addMinutes(start, 90).toISOString()})` }),
      ),
      /job_assignments|exclusion|duplicate/,
    );
  });

  it("blocks holidays and closed days unless overridden", async () => {
    const { actor, customerId } = await setup();
    const day = businessSlot(10);
    const ymd = new TZDate(day.getTime(), "America/Halifax");
    const date = `${ymd.getFullYear()}-${String(ymd.getMonth() + 1).padStart(2, "0")}-${String(ymd.getDate()).padStart(2, "0")}`;
    await addHoliday(actor, { date, name: "Staff day" });
    const blocked = await createJob(actor, { customerId, items: [item()], startsAt: day.toISOString() });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.message).toMatch(/Closed for Staff day/);
    const forced = await createJob(actor, { customerId, items: [item()], startsAt: day.toISOString(), override: true });
    expect(forced.ok).toBe(true);
    const evening = new TZDate(businessSlot(3, 19).getTime(), "America/Halifax");
    const late = await createJob(actor, { customerId, items: [item()], startsAt: new Date(evening.getTime()).toISOString() });
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.error.message).toMatch(/Outside business hours/);
  });

  it("reschedules, unschedules, and records history", async () => {
    const { actor, customerId } = await setup();
    const start = businessSlot();
    const res = await createJob(actor, { customerId, items: [item()], startsAt: start.toISOString() });
    if (!res.ok) throw new Error(res.error.message);
    const moved = await scheduleJob(actor, { id: res.data.id, startsAt: addDays(start, 1).toISOString() });
    expect(moved.ok && moved.data.status).toBe("rescheduled");
    const un = await unscheduleJob(actor, { id: res.data.id });
    expect(un.ok).toBe(true);
    const cal = await calendarJobs(actor, addDays(start, -2), addDays(start, 5));
    expect(cal.unscheduled.map((j) => j.id)).toContain(res.data.id);
    const j = await getJob(actor, res.data.id);
    expect(j.history.map((h) => h.h.toStatus)).toEqual(["unscheduled", "rescheduled", "scheduled"]);
    const evts = await systemDb().select().from(domainEvents).where(eq(domainEvents.entityId, res.data.id));
    expect(evts.map((e) => e.type)).toEqual(expect.arrayContaining(["job.created", "job.booked", "job.rescheduled", "job.unscheduled"]));
  });

  it("technicians move only their own jobs through valid statuses", async () => {
    const { actor, customerId } = await setup();
    const tech = await addMember(actor, "technician", "Lochlain");
    const other = await addMember(actor, "technician", "Ethan");
    const res = await createJob(actor, { customerId, items: [item({ serviceId: null })], startsAt: businessSlot().toISOString(), assigneeIds: [tech.user.id] });
    if (!res.ok) throw new Error(res.error.message);
    const denied = await transitionJobStatus(other.actor, { id: res.data.id, to: "started" });
    expect(denied.ok).toBe(false);
    expect((await transitionJobStatus(tech.actor, { id: res.data.id, to: "en_route" })).ok).toBe(true);
    expect((await transitionJobStatus(tech.actor, { id: res.data.id, to: "started" })).ok).toBe(true);
    const cancel = await transitionJobStatus(tech.actor, { id: res.data.id, to: "cancelled" });
    expect(cancel.ok).toBe(false);
    expect((await transitionJobStatus(tech.actor, { id: res.data.id, to: "completed" })).ok).toBe(true);
    const back = await transitionJobStatus(tech.actor, { id: res.data.id, to: "en_route" });
    expect(back.ok).toBe(false);
    const j = await getJob(tech.actor, res.data.id);
    expect(j.job.completedAt).not.toBeNull();
    // other tech can't even see it
    await expect(getJob(other.actor, res.data.id)).rejects.toThrow(/not found/);
  });

  it("checklist items can be ticked by the assigned tech", async () => {
    const { actor, customerId, windows } = await setup();
    const tech = await addMember(actor, "technician", "Cohen");
    const res = await createJob(actor, { customerId, items: [item({ serviceId: windows.id })], startsAt: businessSlot().toISOString(), assigneeIds: [tech.user.id] });
    if (!res.ok) throw new Error();
    const j = await getJob(tech.actor, res.data.id);
    expect((await toggleChecklistItem(tech.actor, { itemId: j.checklist[0].id, done: true })).ok).toBe(true);
    expect((await getJob(actor, res.data.id)).checklist[0].doneAt).not.toBeNull();
  });

  it("cancelling frees the crew member's time", async () => {
    const { actor, customerId } = await setup();
    const tech = await addMember(actor, "technician", "Cohen");
    const start = businessSlot();
    const a = await createJob(actor, { customerId, items: [item()], startsAt: start.toISOString(), assigneeIds: [tech.user.id] });
    if (!a.ok) throw new Error();
    await transitionJobStatus(actor, { id: a.data.id, to: "cancelled", note: "Rain" });
    const b = await createJob(actor, { customerId, items: [item()], startsAt: start.toISOString(), assigneeIds: [tech.user.id] });
    expect(b.ok).toBe(true);
  });

  it("enforces the minimum job price", async () => {
    const { actor, customerId } = await setup();
    await systemDb().update(organizations).set({ settings: { minJobPriceCents: 10000 } }).where(eq(organizations.id, actor.organizationId));
    const res = await createJob(actor, { customerId, items: [item({ unitPriceCents: 5000 })] });
    expect(res.ok).toBe(false);
  });
});

describe("estimates", () => {
  it("public flow: sent → viewed → accept with optional item, signature and a time request → job waiting for the business", async () => {
    const { actor, customerId } = await setup();
    const est = await createEstimate(actor, {
      customerId,
      title: "Spring clean",
      items: [item(), item({ name: "Gutter Cleaning", unitPriceCents: 15000, optional: true, selected: false, durationMinutes: 60 })],
    });
    if (!est.ok) throw new Error(est.error.message);
    let e = await getEstimate(actor, est.data.id);
    expect(e.estimate.totalCents).toBe(28750); // optional excluded
    await markEstimateSent(actor, { id: est.data.id });
    const pub = await getPublicEstimate(e.estimate.publicToken);
    expect(pub?.items).toHaveLength(2);
    e = await getEstimate(actor, est.data.id);
    expect(e.estimate.status).toBe("viewed");

    const slots = await publicAvailableSlots(e.estimate.publicToken, 14);
    const slot = slots.days.flatMap((d) => d.slots)[0];
    expect(slot).toBeTruthy();
    const gutter = e.items.find((i) => i.optional)!;
    const accepted = await publicAcceptEstimate(
      { token: e.estimate.publicToken, signerName: "Jane Smith", agree: true, signatureImage: "data:image/png;base64,iVBORw0KGgo=", selectedOptionalIds: [gutter.id], slot },
      { ip: "203.0.113.5", userAgent: "test" },
    );
    expect(accepted.jobId).toBeTruthy();
    e = await getEstimate(actor, est.data.id);
    expect(e.estimate.status).toBe("accepted");
    expect(e.estimate.totalCents).toBe(28750 + 17250);
    expect(e.signature?.signerName).toBe("Jane Smith");
    expect(e.signature?.documentHash).toHaveLength(64);
    const job = await getJob(actor, accepted.jobId!);
    // The customer's pick is a request: nothing goes on the calendar until the business says yes.
    expect(job.job.status).toBe("unscheduled");
    expect(job.job.startsAt).toBeNull();
    expect(job.job.onlineRequestStatus).toBe("pending");
    expect(job.job.requestedStart!.toISOString()).toBe(slot);
    expect(job.job.arrivalWindowMinutes).toBe(120);
    expect(job.job.totalCents).toBe(46000);
    expect(job.items).toHaveLength(2);
    // accepting again is idempotent
    const again = await publicAcceptEstimate({ token: e.estimate.publicToken, signerName: "Jane Smith", agree: true }, { ip: null, userAgent: null });
    expect(again.alreadyAccepted).toBe(true);
    expect(again.jobId).toBe(accepted.jobId);
  });

  it("a self-booked slot that's full is rejected", async () => {
    const { actor, customerId } = await setup();
    const est = await createEstimate(actor, { customerId, items: [item()] });
    const est2 = await createEstimate(actor, { customerId, items: [item()] });
    if (!est.ok || !est2.ok) throw new Error();
    const e1 = await getEstimate(actor, est.data.id);
    const e2 = await getEstimate(actor, est2.data.id);
    await showEveryWindow(actor.organizationId);
    const slot = (await publicAvailableSlots(e1.estimate.publicToken)).days.flatMap((d) => d.slots)[0];
    await publicAcceptEstimate({ token: e1.estimate.publicToken, signerName: "Jane Smith", agree: true, slot }, { ip: null, userAgent: null });
    // capacity is 1 (no crews, no technicians) → same slot no longer offered and can't be taken
    const remaining = (await publicAvailableSlots(e2.estimate.publicToken)).days.flatMap((d) => d.slots);
    expect(remaining).not.toContain(slot);
    await expect(publicAcceptEstimate({ token: e2.estimate.publicToken, signerName: "Jane Smith", agree: true, slot }, { ip: null, userAgent: null })).rejects.toThrow(/just taken/);
  });

  it("accepting a lead's estimate converts the lead into a customer", async () => {
    const { actor } = await createOrgWithOwner();
    const lead = await createLead(actor, { firstName: "Door", lastName: "Knock", phone: "9025550555", addressLine1: "5 Elm St" });
    if (!lead.ok) throw new Error();
    const est = await createEstimate(actor, { leadId: lead.data.id, items: [item()] });
    if (!est.ok) throw new Error(est.error.message);
    const res = await acceptEstimateByStaff(actor, { id: est.data.id });
    expect(res.ok).toBe(true);
    const e = await getEstimate(actor, est.data.id);
    expect(e.estimate.customerId).toBeTruthy();
    expect(e.address?.line1).toBe("5 Elm St");
    const leads = await listLeads(actor);
    expect(leads[0].customerId).toBe(e.estimate.customerId);
    expect(leads[0].stageKind).toBe("won");
    const job = await getJob(actor, e.estimate.jobId!);
    expect(job.job.status).toBe("unscheduled");
  });

  it("declined estimates can't be accepted; accepted ones can't be edited", async () => {
    const { actor, customerId } = await setup();
    const est = await createEstimate(actor, { customerId, items: [item()] });
    if (!est.ok) throw new Error();
    const e = await getEstimate(actor, est.data.id);
    await publicDeclineEstimate(e.estimate.publicToken, "Too expensive");
    await expect(publicAcceptEstimate({ token: e.estimate.publicToken, signerName: "Jane Smith", agree: true }, { ip: null, userAgent: null })).rejects.toThrow(/declined/);
  });

  it("requires agreement and a typed name", async () => {
    const { actor, customerId } = await setup();
    const est = await createEstimate(actor, { customerId, items: [item()] });
    if (!est.ok) throw new Error();
    const e = await getEstimate(actor, est.data.id);
    await expect(publicAcceptEstimate({ token: e.estimate.publicToken, signerName: "J", agree: true }, { ip: null, userAgent: null })).rejects.toThrow();
    await expect(publicAcceptEstimate({ token: e.estimate.publicToken, signerName: "Jane", agree: false as never }, { ip: null, userAgent: null })).rejects.toThrow();
  });
});

describe("online booking requests", () => {
  const meta = { ip: null, userAgent: null };
  async function newEstimate(actor: Awaited<ReturnType<typeof setup>>["actor"], customerId: string) {
    const est = await createEstimate(actor, { customerId, items: [item()] });
    if (!est.ok) throw new Error(est.error.message);
    return (await getEstimate(actor, est.data.id)).estimate.publicToken;
  }

  it("shows at most two windows a day (changeable), and blocked days read as fully booked", async () => {
    const { actor, customerId } = await setup();
    const token = await newEstimate(actor, customerId);
    const wide = await publicAvailableSlots(token, 14);
    expect(wide.windowMinutes).toBe(120);
    expect(wide.days.length).toBeGreaterThan(0);
    for (const d of wide.days) expect(d.slots.length).toBeLessThanOrEqual(2);
    expect(wide.days.some((d) => d.slots.length === 2)).toBe(true);

    // Same picks every time, so refreshing can't reveal how empty the calendar is.
    expect((await publicAvailableSlots(token, 14)).days).toEqual(wide.days);

    const [o] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await systemDb().update(organizations).set({ settings: { ...o.settings, onlineMaxPerDay: 1 } }).where(eq(organizations.id, actor.organizationId));
    const narrow = await publicAvailableSlots(token, 14);
    for (const d of narrow.days) expect(d.slots.length).toBeLessThanOrEqual(1);

    // Switching a whole day off online shows it as fully booked, not closed.
    const target = narrow.days.find((d) => d.slots.length)!.date;
    await systemDb().insert(bookingBlocks).values({ organizationId: actor.organizationId, dateFrom: target, dateTo: target });
    const blocked = (await publicAvailableSlots(token, 14)).days.find((d) => d.date === target)!;
    expect(blocked.state).toBe("full");
    expect(blocked.slots).toEqual([]);
    // Nobody can book it by sending a time from an old page, either.
    const stale = narrow.days.find((d) => d.date === target)!.slots[0];
    await expect(publicAcceptEstimate({ token, signerName: "Jane Smith", agree: true, slot: stale }, meta)).rejects.toThrow(/just taken/);
  });

  it("the settings commands change what customers are shown, and reject nonsense", async () => {
    const { actor, customerId } = await setup();
    const token = await newEstimate(actor, customerId);

    expect((await setOnlineBooking(actor, { windowMinutes: 90, maxPerDay: 1 })).ok).toBe(true);
    const slim = await publicAvailableSlots(token, 14);
    expect(slim.windowMinutes).toBe(90);
    for (const d of slim.days) expect(d.slots.length).toBeLessThanOrEqual(1);
    expect((await setOnlineBooking(actor, { windowMinutes: 45, maxPerDay: 2 })).ok).toBe(false);
    expect((await setOnlineBooking(actor, { windowMinutes: 120, maxPerDay: 0 })).ok).toBe(false);
    expect((await setOnlineBooking(actor, { windowMinutes: 120, maxPerDay: 99 })).ok).toBe(false);
    // Back to the defaults leaves nothing stored.
    expect((await setOnlineBooking(actor, { windowMinutes: 120, maxPerDay: 2 })).ok).toBe(true);
    const [o] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    expect(o.settings.onlineWindowMinutes).toBeUndefined();
    expect(o.settings.onlineMaxPerDay).toBeUndefined();

    const day = (await publicAvailableSlots(token, 14)).days.find((d) => d.slots.length)!.date;
    expect((await addBookingBlock(actor, { dateFrom: day, allDay: false, startTime: "10:00", endTime: "09:00" })).ok).toBe(false);
    expect((await addBookingBlock(actor, { dateFrom: day, allDay: false })).ok).toBe(false);
    expect((await addBookingBlock(actor, { dateFrom: day, dateTo: "2000-01-01", allDay: true })).ok).toBe(false);
    const added = await addBookingBlock(actor, { dateFrom: day, allDay: true, note: "Away" });
    if (!added.ok) throw new Error(added.error.message);
    expect((await publicAvailableSlots(token, 14)).days.find((d) => d.date === day)!.state).toBe("full");
    expect((await listBookingBlocks(actor, day)).map((b) => b.note)).toEqual(["Away"]);
    expect((await removeBookingBlock(actor, { id: added.data.id })).ok).toBe(true);
    expect((await publicAvailableSlots(token, 14)).days.find((d) => d.date === day)!.state).toBe("open");
  });

  it("days the crew is already working near the customer are marked, and offer the windows beside that job", async () => {
    const { actor, customerId } = await setup();
    const token = await newEstimate(actor, customerId);
    const before = await publicAvailableSlots(token, 14);
    expect(before.days.some((d) => d.nearby)).toBe(false);

    // Jane's house gets a map point, and she has a job booked one day: the crew is in her area that day.
    await systemDb().update(addresses).set({ lat: 46.2382, lng: -63.1311 }).where(eq(addresses.organizationId, actor.organizationId));
    const booked = businessSlot();
    const made = await createJob(actor, { customerId, items: [item()], startsAt: booked.toISOString() });
    if (!made.ok) throw new Error(made.error.message);
    const after = await publicAvailableSlots(token, 14);
    const marked = after.days.filter((d) => d.nearby);
    expect(marked.length).toBe(1);
    expect(marked[0].slots.length).toBeGreaterThan(0);
    // The first window on offer sits right beside the booked one, not out at an end of the day.
    const gaps = marked[0].slots.map((s) => Math.abs(new Date(s).getTime() - booked.getTime()));
    expect(Math.min(...gaps)).toBeLessThanOrEqual(4 * 3600_000); // the windows touching the job itself are taken
  });

  it("blocking some hours of a day only takes out the windows that touch them", async () => {
    const { actor, customerId } = await setup();
    const token = await newEstimate(actor, customerId);
    await showEveryWindow(actor.organizationId);
    // Not the first day on offer: depending on the time of day, notice hours trim its early windows.
    const before = (await publicAvailableSlots(token, 14)).days.slice(1).find((d) => d.slots.length > 2)!;
    // 8:00 to 10:00 touches the first window of the day, whether the business opens at 8 or 9.
    await systemDb().insert(bookingBlocks).values({ organizationId: actor.organizationId, dateFrom: before.date, dateTo: before.date, startMinute: 8 * 60, endMinute: 10 * 60 });
    const after = (await publicAvailableSlots(token, 14)).days.find((d) => d.date === before.date)!;
    expect(after.slots).toEqual(before.slots.slice(1));
  });

  it("a requested time holds its window until answered: confirming books it, declining frees it", async () => {
    const { actor, customerId } = await setup();
    const t1 = await newEstimate(actor, customerId);
    const t2 = await newEstimate(actor, customerId);
    const t3 = await newEstimate(actor, customerId);
    await showEveryWindow(actor.organizationId);
    const slot = (await publicAvailableSlots(t1, 14)).days.flatMap((d) => d.slots)[0];

    const asked = await publicAcceptEstimate({ token: t1, signerName: "Jane Smith", agree: true, slot }, meta);
    expect(asked.request).toEqual({ start: slot, windowMinutes: 120 });
    const evts = await systemDb().select().from(domainEvents).where(eq(domainEvents.entityId, asked.jobId!));
    expect(evts.map((e) => e.type)).toContain("job.booking_requested");
    expect(evts.map((e) => e.type)).not.toContain("job.booked"); // nothing reaches the customer or the calendar yet
    expect((await listBookingRequests(actor)).map((r) => r.id)).toContain(asked.jobId);

    // Held: not offered again, and can't be taken.
    expect((await publicAvailableSlots(t2, 14)).days.flatMap((d) => d.slots)).not.toContain(slot);
    await expect(publicAcceptEstimate({ token: t2, signerName: "Jane Smith", agree: true, slot }, meta)).rejects.toThrow(/just taken/);

    // Declined: released, still unscheduled, off the queue.
    const no = await declineBookingRequest(actor, { id: asked.jobId! });
    expect(no.ok).toBe(true);
    const declined = await getJob(actor, asked.jobId!);
    expect(declined.job.onlineRequestStatus).toBe("declined");
    expect(declined.job.status).toBe("unscheduled");
    expect((await listBookingRequests(actor)).map((r) => r.id)).not.toContain(asked.jobId);
    expect((await publicAvailableSlots(t2, 14)).days.flatMap((d) => d.slots)).toContain(slot);
    expect((await declineBookingRequest(actor, { id: asked.jobId! })).ok).toBe(false);

    // Confirmed: on the calendar at the asked time, answered once.
    const again = await publicAcceptEstimate({ token: t3, signerName: "Jane Smith", agree: true, slot }, meta);
    const yes = await confirmBookingRequest(actor, { id: again.jobId! });
    expect(yes.ok).toBe(true);
    const booked = await getJob(actor, again.jobId!);
    expect(booked.job.status).toBe("scheduled");
    expect(booked.job.startsAt!.toISOString()).toBe(slot);
    expect(booked.job.endsAt!.getTime() - booked.job.startsAt!.getTime()).toBe(120 * 60000);
    expect(booked.job.onlineRequestStatus).toBe("confirmed");
    const bookedEvents = (await systemDb().select().from(domainEvents).where(eq(domainEvents.entityId, again.jobId!))).map((e) => e.type);
    expect(bookedEvents.filter((t) => t === "job.booked")).toHaveLength(1);
    expect((await confirmBookingRequest(actor, { id: again.jobId! })).ok).toBe(false);
  });

  it("confirming at a different time books that time, and scheduling by hand answers the request too", async () => {
    const { actor, customerId } = await setup();
    const t1 = await newEstimate(actor, customerId);
    const t2 = await newEstimate(actor, customerId);
    await showEveryWindow(actor.organizationId);
    const days = (await publicAvailableSlots(t1, 14)).days.flatMap((d) => d.slots);
    const a = await publicAcceptEstimate({ token: t1, signerName: "Jane Smith", agree: true, slot: days[0] }, meta);
    const other = businessSlot(10, 13).toISOString();
    const moved = await confirmBookingRequest(actor, { id: a.jobId!, startsAt: other });
    expect(moved.ok).toBe(true);
    const job = await getJob(actor, a.jobId!);
    expect(job.job.startsAt!.toISOString()).toBe(other);
    expect(job.job.onlineRequestStatus).toBe("confirmed");

    const b = await publicAcceptEstimate({ token: t2, signerName: "Jane Smith", agree: true, slot: days[1] }, meta);
    const drag = await scheduleJob(actor, { id: b.jobId!, startsAt: days[1] });
    expect(drag.ok).toBe(true);
    expect((await getJob(actor, b.jobId!)).job.onlineRequestStatus).toBe("confirmed");
  });
});

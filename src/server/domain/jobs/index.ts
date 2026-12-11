import "server-only";
import { q } from "@/server/db/qualified";
import { z } from "zod";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { addMinutes } from "date-fns";
import type { Tx } from "@/server/db/client";
import {
  addresses,
  checklistTemplates,
  crewMembers,
  crews,
  customers,
  jobAssignments,
  jobChecklistItems,
  jobItems,
  jobStatusHistory,
  jobs,
  memberships,
  services,
  user,
} from "@/server/db/schema";
import { computeTotals, type Discount } from "@/lib/money";
import { generateToken } from "@/server/auth/tokens";
import { defineCommand, query, type CommandContext } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { conflict, forbidden, invalid, notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { boolish, optText, uuidOrNull } from "../_core/schemas";
import { validateCustomFields } from "../custom-fields";
import { checkBookingWindow, findConflicts, loadSchedulingRules, rangeLiteral } from "../scheduling";

// ---------- Line items & totals ----------

export const lineItemInput = z.object({
  serviceId: uuidOrNull,
  name: z.string().trim().min(1, "Name the item").max(200),
  description: optText(2000),
  quantity: z.coerce.number().positive("Quantity must be more than 0").max(100000),
  unitPriceCents: z.coerce.number().int().min(0),
  taxRateBps: z.coerce.number().int().min(0).max(10000).nullable().optional().transform((v) => v ?? null),
  durationMinutes: z.coerce.number().int().min(0).max(24 * 60).nullable().optional().transform((v) => v ?? null),
  optional: boolish.default(false),
  selected: boolish.default(true),
});
export type LineItemInput = z.output<typeof lineItemInput>;

export const discountInput = z
  .object({ type: z.enum(["none", "amount", "percent"]).default("none"), value: z.coerce.number().min(0).default(0) })
  .default({ type: "none", value: 0 })
  .refine((d) => d.type !== "percent" || d.value <= 100, { message: "Discount can't exceed 100%", path: ["value"] });

/** discount.value is dollars for "amount" and percent for "percent" in the input; stored as cents / basis points. */
export function normalizeDiscount(d: z.output<typeof discountInput>): { type: "none" | "amount" | "percent"; stored: number; calc: Discount } {
  if (d.type === "amount") {
    const cents = Math.round(d.value * 100);
    return { type: "amount", stored: cents, calc: { type: "amount", cents } };
  }
  if (d.type === "percent") {
    const bps = Math.round(d.value * 100);
    return { type: "percent", stored: bps, calc: { type: "percent", bps } };
  }
  return { type: "none", stored: 0, calc: null };
}

export function totalsFor(items: LineItemInput[], discount: Discount) {
  return computeTotals(
    items.map((i) => ({ quantity: i.quantity, unitPriceCents: i.unitPriceCents, taxRateBps: i.taxRateBps, included: !i.optional || i.selected })),
    discount,
  );
}

// ---------- Inputs ----------

const scheduleFields = {
  startsAt: z.union([z.iso.datetime({ offset: true }), z.literal(""), z.null()]).optional().transform((v) => (v ? new Date(v) : null)),
  durationMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(16 * 60).optional().nullable(),
  assigneeIds: z.array(z.uuid()).max(20).default([]),
  crewId: uuidOrNull,
  /** Allow booking outside business hours / on closed days (never allows double-booking). */
  override: boolish.default(false),
};

export const createJobInput = z.object({
  customerId: z.uuid("Choose a customer"),
  addressId: uuidOrNull,
  title: optText(200),
  items: z.array(lineItemInput).min(1, "Add at least one service").max(100),
  discount: discountInput,
  salespersonId: uuidOrNull,
  instructions: optText(5000),
  internalNotes: optText(5000),
  indicators: z.array(z.uuid()).max(20).default([]),
  customFields: z.record(z.string(), z.unknown()).optional(),
  estimateId: uuidOrNull,
  servicePlanVisitId: uuidOrNull,
  ...scheduleFields,
});

// ---------- Helpers ----------

async function crewUserIds(tx: Tx, organizationId: string, crewId: string | null) {
  if (!crewId) return [];
  const rows = await tx
    .select({ userId: crewMembers.userId })
    .from(crewMembers)
    .innerJoin(crews, eq(crews.id, crewMembers.crewId))
    .where(and(eq(crewMembers.crewId, crewId), eq(crews.organizationId, organizationId)));
  return rows.map((r) => r.userId);
}

async function assertActiveMembers(tx: Tx, organizationId: string, userIds: string[]) {
  if (!userIds.length) return;
  const rows = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active"), inArray(memberships.userId, userIds)));
  if (rows.length !== new Set(userIds).size) throw invalid("One of the selected team members isn't active.", { assigneeIds: ["Choose active team members"] });
}

/**
 * Validates the window and people, then writes assignments. Throws a CONFLICT with names when someone is double-booked.
 * The exclusion constraint on job_assignments is the final guarantee against races.
 */
async function applySchedule(
  ctx: CommandContext,
  jobId: string,
  p: { startsAt: Date; endsAt: Date; assigneeIds: string[]; crewId: string | null; override: boolean; minNoticeHours?: number | null; strict?: boolean },
) {
  const { tx, actor } = ctx;
  const people = [...new Set([...p.assigneeIds, ...(await crewUserIds(tx, actor.organizationId, p.crewId))])];
  await assertActiveMembers(tx, actor.organizationId, people);
  const rules = await loadSchedulingRules(tx, actor.organizationId, p.startsAt, p.endsAt);
  const problems = checkBookingWindow(rules, p.startsAt, p.endsAt, { now: p.strict ? new Date() : undefined, minNoticeHours: p.minNoticeHours });
  const blocking = problems.filter((x) => p.strict || !p.override || x.code === "TOO_SHORT");
  if (blocking.length) throw precondition(blocking.map((b) => b.message).join(" ") + (p.strict ? "" : " Choose another time, or book anyway."));
  const conflicts = await findConflicts(tx, actor.organizationId, people, p.startsAt, p.endsAt, jobId);
  if (conflicts.length) {
    const c = conflicts[0];
    throw conflict(`${c.userName} is already booked on job #${c.jobNumber} at that time.`);
  }
  // Replace assignments
  await tx.delete(jobAssignments).where(eq(jobAssignments.jobId, jobId));
  if (people.length) {
    await tx.insert(jobAssignments).values(
      people.map((u) => ({ organizationId: actor.organizationId, jobId, userId: u, active: true, during: rangeLiteral(p.startsAt, p.endsAt) })),
    );
  }
  return people;
}

async function addChecklistFromServices(tx: Tx, organizationId: string, jobId: string, serviceIds: string[]) {
  if (!serviceIds.length) return;
  const templates = await tx
    .select()
    .from(checklistTemplates)
    .where(and(eq(checklistTemplates.organizationId, organizationId), eq(checklistTemplates.active, true), inArray(checklistTemplates.serviceId, serviceIds)));
  const labels = [...new Set(templates.flatMap((t) => t.items))];
  if (labels.length) {
    await tx.insert(jobChecklistItems).values(labels.map((label, i) => ({ organizationId, jobId, label, sortOrder: i })));
  }
}

async function recordStatus(tx: Tx, actor: Actor, jobId: string, from: string | null, to: string, note?: string | null, loc?: { lat?: number | null; lng?: number | null }) {
  await tx.insert(jobStatusHistory).values({
    organizationId: actor.organizationId,
    jobId,
    fromStatus: from as never,
    toStatus: to as never,
    note: note ?? null,
    changedBy: actor.userId,
    lat: loc?.lat ?? null,
    lng: loc?.lng ?? null,
  });
}

function jobDurationFromItems(items: LineItemInput[]) {
  const sum = items.filter((i) => !i.optional || i.selected).reduce((s, i) => s + (i.durationMinutes ?? 0), 0);
  return sum > 0 ? sum : 60;
}

// ---------- Commands ----------

export async function createJobInTx(ctx: CommandContext, input: z.output<typeof createJobInput>, opts: { strict?: boolean; minNoticeHours?: number | null } = {}) {
  const { tx, actor, emit } = ctx;
  const [cust] = await tx.select({ id: customers.id, name: customers.displayName }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.organizationId, actor.organizationId), isNull(customers.deletedAt)));
  if (!cust) throw notFound("Customer");
  let addressId = input.addressId;
  if (addressId) {
    const [a] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.id, addressId), eq(addresses.customerId, cust.id), isNull(addresses.deletedAt)));
    if (!a) throw invalid("That address doesn't belong to this customer.", { addressId: ["Choose one of the customer's addresses"] });
  } else {
    const [a] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.customerId, cust.id), isNull(addresses.deletedAt))).orderBy(desc(addresses.isPrimary)).limit(1);
    addressId = a?.id ?? null;
  }
  const disc = normalizeDiscount(input.discount);
  const totals = totalsFor(input.items, disc.calc);
  const minPrice = (await loadSchedulingRules(tx, actor.organizationId)).settings.minJobPriceCents ?? 0;
  if (minPrice > 0 && totals.subtotalCents - totals.discountCents < minPrice && !input.override) {
    throw precondition(`The minimum job price is $${(minPrice / 100).toFixed(2)} before tax.`);
  }
  const custom = await validateCustomFields(tx, actor.organizationId, "job", input.customFields);
  const number = await nextNumber(tx, actor.organizationId, "job");
  const duration = input.durationMinutes ?? jobDurationFromItems(input.items);
  const startsAt = input.startsAt;
  const endsAt = startsAt ? addMinutes(startsAt, duration) : null;
  const included = input.items.filter((i) => !i.optional || i.selected);
  const [job] = await tx
    .insert(jobs)
    .values({
      organizationId: actor.organizationId,
      number,
      customerId: cust.id,
      addressId,
      estimateId: input.estimateId,
      servicePlanVisitId: input.servicePlanVisitId,
      title: input.title ?? included.map((i) => i.name).join(", ").slice(0, 200),
      status: startsAt ? "scheduled" : "unscheduled",
      startsAt,
      endsAt,
      crewId: input.crewId,
      salespersonId: input.salespersonId,
      instructions: input.instructions,
      internalNotes: input.internalNotes,
      discountType: disc.type,
      discountValue: disc.stored,
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      taxCents: totals.taxCents,
      totalCents: totals.totalCents,
      indicators: input.indicators,
      customFields: custom,
      confirmationToken: generateToken(24),
      createdBy: actor.userId,
    })
    .returning({ id: jobs.id, number: jobs.number });
  await tx.insert(jobItems).values(
    included.map((i, idx) => ({
      organizationId: actor.organizationId,
      jobId: job.id,
      serviceId: i.serviceId,
      name: i.name,
      description: i.description,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      taxRateBps: i.taxRateBps,
      durationMinutes: i.durationMinutes,
      lineTotalCents: totals.lineTotals[input.items.indexOf(i)],
      sortOrder: idx,
    })),
  );
  await addChecklistFromServices(tx, actor.organizationId, job.id, included.map((i) => i.serviceId).filter((x): x is string => !!x));
  if (startsAt && endsAt) {
    await applySchedule(ctx, job.id, { startsAt, endsAt, assigneeIds: input.assigneeIds, crewId: input.crewId, override: input.override, strict: opts.strict, minNoticeHours: opts.minNoticeHours });
  }
  await recordStatus(tx, actor, job.id, null, startsAt ? "scheduled" : "unscheduled", input.estimateId ? "Created from estimate" : null);
  await emit({ type: "job.created", entityType: "job", entityId: job.id, payload: { number, customerId: cust.id, totalCents: totals.totalCents } });
  if (startsAt) await emit({ type: "job.booked", entityType: "job", entityId: job.id, payload: { startsAt: startsAt.toISOString(), customerId: cust.id } });
  return { id: job.id, number: job.number };
}

export const createJob = defineCommand({
  name: "jobs.create",
  permission: "jobs.create",
  input: createJobInput,
  run: (ctx, input) => {
    if ((input.startsAt || input.assigneeIds.length) && !can(ctx.actor, "calendar.schedule")) {
      // Sales reps can create jobs but scheduling crews requires calendar.schedule
      if (input.assigneeIds.length || input.crewId) throw forbidden("You can't assign crews. Leave the job unassigned for the office to schedule.");
    }
    return createJobInTx(ctx, input);
  },
});

export const updateJobDetails = defineCommand({
  name: "jobs.updateDetails",
  permission: "jobs.edit",
  input: z.object({
    id: z.uuid(),
    title: optText(200),
    addressId: uuidOrNull,
    items: z.array(lineItemInput).min(1, "Add at least one service").max(100),
    discount: discountInput,
    salespersonId: uuidOrNull,
    instructions: optText(5000),
    internalNotes: optText(5000),
    indicators: z.array(z.uuid()).max(20).default([]),
    customFields: z.record(z.string(), z.unknown()).optional(),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    // Phase 3 adds: jobs with issued invoices can't change price.
    const disc = normalizeDiscount(input.discount);
    const totals = totalsFor(input.items, disc.calc);
    const custom = await validateCustomFields(tx, actor.organizationId, "job", input.customFields ?? (job.customFields as Record<string, unknown>));
    if (input.addressId) {
      const [a] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.id, input.addressId), eq(addresses.customerId, job.customerId)));
      if (!a) throw invalid("That address doesn't belong to this customer.");
    }
    await tx
      .update(jobs)
      .set({
        title: input.title,
        addressId: input.addressId ?? job.addressId,
        salespersonId: input.salespersonId,
        instructions: input.instructions,
        internalNotes: input.internalNotes,
        indicators: input.indicators,
        customFields: custom,
        discountType: disc.type,
        discountValue: disc.stored,
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
      })
      .where(eq(jobs.id, job.id));
    await tx.delete(jobItems).where(eq(jobItems.jobId, job.id));
    const included = input.items.filter((i) => !i.optional || i.selected);
    await tx.insert(jobItems).values(
      included.map((i, idx) => ({
        organizationId: actor.organizationId,
        jobId: job.id,
        serviceId: i.serviceId,
        name: i.name,
        description: i.description,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        taxRateBps: i.taxRateBps,
        durationMinutes: i.durationMinutes,
        lineTotalCents: totals.lineTotals[input.items.indexOf(i)],
        sortOrder: idx,
      })),
    );
    await emit({ type: "job.updated", entityType: "job", entityId: job.id, payload: { totalCents: totals.totalCents } });
  },
});

export const scheduleJob = defineCommand({
  name: "jobs.schedule",
  permission: "calendar.schedule",
  input: z.object({
    id: z.uuid(),
    startsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
    durationMinutes: z.coerce.number().int().min(15).max(16 * 60).optional().nullable(),
    assigneeIds: z.array(z.uuid()).max(20).optional(),
    crewId: z.union([z.uuid(), z.literal(""), z.null()]).optional(),
    override: boolish.default(false),
  }),
  run: async (ctx, input) => {
    const { tx, actor, emit } = ctx;
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    if (job.status === "completed") throw precondition("Completed jobs can't be moved.");
    if (job.status === "started" || job.status === "en_route") throw precondition("This job is in progress. Finish or cancel it first.");
    const duration = input.durationMinutes ?? (job.startsAt && job.endsAt ? (job.endsAt.getTime() - job.startsAt.getTime()) / 60000 : 60);
    const endsAt = addMinutes(input.startsAt, duration);
    const current = await tx.select({ userId: jobAssignments.userId }).from(jobAssignments).where(eq(jobAssignments.jobId, job.id));
    const assigneeIds = input.assigneeIds ?? current.map((c) => c.userId);
    const crewId = input.crewId === undefined ? job.crewId : input.crewId || null;
    const people = await applySchedule(ctx, job.id, { startsAt: input.startsAt, endsAt, assigneeIds: input.crewId !== undefined && input.assigneeIds === undefined ? [] : assigneeIds, crewId, override: input.override });
    const wasScheduled = job.startsAt && ["scheduled", "rescheduled"].includes(job.status);
    const timeChanged = !job.startsAt || job.startsAt.getTime() !== input.startsAt.getTime() || job.endsAt?.getTime() !== endsAt.getTime();
    const newStatus = wasScheduled && timeChanged ? "rescheduled" : job.status === "rescheduled" ? "rescheduled" : "scheduled";
    await tx.update(jobs).set({ startsAt: input.startsAt, endsAt, crewId, status: newStatus, cancelledAt: null, cancelReason: null }).where(eq(jobs.id, job.id));
    if (job.status !== newStatus) await recordStatus(tx, actor, job.id, job.status, newStatus, wasScheduled ? `Moved from ${job.startsAt!.toISOString()}` : null);
    // Putting a job on the calendar, from anywhere, answers the customer's online time request.
    if (job.onlineRequestStatus === "pending") await tx.update(jobs).set({ onlineRequestStatus: "confirmed", onlineResolvedAt: new Date() }).where(eq(jobs.id, job.id));
    if (wasScheduled && timeChanged) {
      await emit({ type: "job.rescheduled", entityType: "job", entityId: job.id, payload: { from: job.startsAt!.toISOString(), to: input.startsAt.toISOString(), customerId: job.customerId } });
    } else if (!wasScheduled) {
      await emit({ type: "job.booked", entityType: "job", entityId: job.id, payload: { startsAt: input.startsAt.toISOString(), customerId: job.customerId } });
    }
    if (people.join() !== current.map((c) => c.userId).join()) {
      await emit({ type: "job.assigned", entityType: "job", entityId: job.id, payload: { userIds: people } });
    }
    return { status: newStatus };
  },
});

export const unscheduleJob = defineCommand({
  name: "jobs.unschedule",
  permission: "calendar.schedule",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    if (!["scheduled", "rescheduled"].includes(job.status)) throw precondition("Only scheduled jobs can be moved back to unscheduled.");
    await tx.update(jobs).set({ status: "unscheduled", startsAt: null, endsAt: null }).where(eq(jobs.id, job.id));
    await tx.update(jobAssignments).set({ active: false, during: null }).where(eq(jobAssignments.jobId, job.id));
    await recordStatus(tx, actor, job.id, job.status, "unscheduled");
    await emit({ type: "job.unscheduled", entityType: "job", entityId: job.id });
  },
});

/**
 * Says yes to a time a customer asked for online: the job goes on the calendar at the time they asked for, or at another
 * time the business picks. Nothing is sent to the customer; the owner tells them.
 */
export const confirmBookingRequest = defineCommand({
  name: "jobs.confirmBookingRequest",
  permission: "calendar.schedule",
  input: z.object({
    id: z.uuid(),
    /** Leave out to book the time the customer asked for. */
    startsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)).optional(),
    override: boolish.default(false),
  }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    if (job.onlineRequestStatus !== "pending" || job.status !== "unscheduled") throw precondition("This booking request has already been answered.");
    const startsAt = input.startsAt ?? job.requestedStart;
    if (!startsAt) throw precondition("This request has no time to confirm. Pick one.");
    const minutes = job.requestedStart && job.requestedEnd ? Math.round((job.requestedEnd.getTime() - job.requestedStart.getTime()) / 60000) : null;
    return scheduleJob.inTx(ctx, { id: job.id, startsAt: startsAt.toISOString(), durationMinutes: minutes, override: input.override });
  },
});

/** Turns down a time a customer asked for online. The job stays, unscheduled, and the time is free for others again. */
export const declineBookingRequest = defineCommand({
  name: "jobs.declineBookingRequest",
  permission: "calendar.schedule",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    if (job.onlineRequestStatus !== "pending" || job.status !== "unscheduled") throw precondition("This booking request has already been answered.");
    await tx.update(jobs).set({ onlineRequestStatus: "declined", onlineResolvedAt: new Date() }).where(eq(jobs.id, job.id));
    await recordStatus(tx, actor, job.id, "unscheduled", "unscheduled", "Online time request declined");
    await emit({ type: "job.booking_declined", entityType: "job", entityId: job.id, payload: { customerId: job.customerId } });
  },
});

/** Times customers asked for online that the business hasn't answered yet, soonest first. */
export async function listBookingRequests(actor: Actor) {
  return query(actor, "calendar.schedule", (tx) =>
    tx
      .select({
        id: jobs.id,
        number: jobs.number,
        title: jobs.title,
        totalCents: jobs.totalCents,
        requestedStart: jobs.requestedStart,
        requestedEnd: jobs.requestedEnd,
        windowMinutes: jobs.arrivalWindowMinutes,
        requestedAt: jobs.onlineRequestedAt,
        customerId: customers.id,
        customerName: customers.displayName,
        firstName: customers.firstName,
        phone: customers.phone,
        email: customers.email,
        line1: addresses.line1,
        city: addresses.city,
      })
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .leftJoin(addresses, eq(addresses.id, jobs.addressId))
      .where(and(eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt), eq(jobs.status, "unscheduled"), eq(jobs.onlineRequestStatus, "pending")))
      .orderBy(asc(jobs.requestedStart)),
  );
}

/** How many online booking requests are waiting for an answer. Zero (not an error) for people who can't answer them. */
export async function countBookingRequests(actor: Actor): Promise<number> {
  if (!can(actor, "calendar.schedule")) return 0;
  return query(actor, "calendar.schedule", async (tx) => {
    const [row] = await tx
      .select({ n: count() })
      .from(jobs)
      .where(and(eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt), eq(jobs.status, "unscheduled"), eq(jobs.onlineRequestStatus, "pending")));
    return row?.n ?? 0;
  });
}

const TRANSITIONS: Record<string, string[]> = {
  unscheduled: ["cancelled"],
  scheduled: ["en_route", "started", "completed", "cancelled"],
  rescheduled: ["en_route", "started", "completed", "cancelled"],
  en_route: ["started", "completed", "cancelled", "scheduled"],
  started: ["completed", "cancelled"],
  completed: ["started"],
  cancelled: [],
};

export const transitionJobStatus = defineCommand({
  name: "jobs.transition",
  permission: ["jobs.update_status", "jobs.edit"],
  input: z.object({
    id: z.uuid(),
    to: z.enum(["en_route", "started", "completed", "cancelled", "scheduled"]),
    note: optText(1000),
    lat: z.coerce.number().optional().nullable(),
    lng: z.coerce.number().optional().nullable(),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    if (!can(actor, "jobs.edit")) {
      // field staff can only move their own jobs
      const [mine] = await tx.select({ id: jobAssignments.id }).from(jobAssignments).where(and(eq(jobAssignments.jobId, job.id), eq(jobAssignments.userId, actor.userId!)));
      if (!mine) throw forbidden("You're not assigned to this job.");
      if (input.to === "cancelled") throw forbidden("Ask the office to cancel jobs.");
    }
    if (!TRANSITIONS[job.status]?.includes(input.to)) throw precondition(`A ${job.status.replace("_", " ")} job can't be marked ${input.to.replace("_", " ")}.`);
    if (job.status === "completed" && input.to === "started") assertCan(actor, "jobs.edit");
    const now = new Date();
    const patch: Partial<typeof jobs.$inferInsert> = { status: input.to };
    if (input.to === "en_route") patch.enRouteAt = now;
    if (input.to === "started") patch.startedAt = job.startedAt ?? now;
    if (input.to === "completed") patch.completedAt = now;
    if (job.status === "completed") patch.completedAt = null;
    if (input.to === "cancelled") {
      patch.cancelledAt = now;
      patch.cancelReason = input.note;
      await tx.update(jobAssignments).set({ active: false }).where(eq(jobAssignments.jobId, job.id));
    }
    await tx.update(jobs).set(patch).where(eq(jobs.id, job.id));
    await recordStatus(tx, actor, job.id, job.status, input.to, input.note, input);
    const evt = { en_route: "job.en_route", started: "job.started", completed: "job.completed", cancelled: "job.cancelled", scheduled: "job.status_reverted" }[input.to];
    await emit({ type: job.status === "completed" ? "job.reopened" : evt, entityType: "job", entityId: job.id, payload: { from: job.status, to: input.to, customerId: job.customerId, totalCents: job.totalCents } });
    return { status: input.to };
  },
});

export const toggleChecklistItem = defineCommand({
  name: "jobs.toggleChecklist",
  permission: ["jobs.update_status", "jobs.edit"],
  input: z.object({ itemId: z.uuid(), done: z.boolean() }),
  run: async ({ tx, actor }, input) => {
    const [item] = await tx.select().from(jobChecklistItems).where(and(eq(jobChecklistItems.id, input.itemId), eq(jobChecklistItems.organizationId, actor.organizationId)));
    if (!item) throw notFound("Checklist item");
    if (!can(actor, "jobs.edit")) {
      const [mine] = await tx.select({ id: jobAssignments.id }).from(jobAssignments).where(and(eq(jobAssignments.jobId, item.jobId), eq(jobAssignments.userId, actor.userId!)));
      if (!mine) throw forbidden("You're not assigned to this job.");
    }
    await tx.update(jobChecklistItems).set({ doneAt: input.done ? new Date() : null, doneBy: input.done ? actor.userId : null }).where(eq(jobChecklistItems.id, item.id));
  },
});

export const addChecklistItem = defineCommand({
  name: "jobs.addChecklistItem",
  permission: ["jobs.edit", "jobs.update_status"],
  input: z.object({ jobId: z.uuid(), label: z.string().trim().min(1).max(200) }),
  run: async ({ tx, actor }, input) => {
    const [job] = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.organizationId, actor.organizationId)));
    if (!job) throw notFound("Job");
    const [{ max }] = await tx.select({ max: sql<number>`coalesce(max(sort_order), -1)::int` }).from(jobChecklistItems).where(eq(jobChecklistItems.jobId, job.id));
    await tx.insert(jobChecklistItems).values({ organizationId: actor.organizationId, jobId: job.id, label: input.label, sortOrder: max + 1 });
  },
});

export const deleteJob = defineCommand({
  name: "jobs.delete",
  permission: "jobs.delete",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt)));
    if (!job) throw notFound("Job");
    if (job.status === "completed") throw precondition("Completed jobs are part of your financial history and can't be deleted.");
    await tx.update(jobs).set({ deletedAt: new Date() }).where(eq(jobs.id, job.id));
    await tx.update(jobAssignments).set({ active: false }).where(eq(jobAssignments.jobId, job.id));
    await emit({ type: "job.deleted", entityType: "job", entityId: job.id });
  },
});

// ---------- Queries ----------

const assigneeAgg = sql<{ id: string; name: string }[]>`coalesce((select json_agg(json_build_object('id', u.id, 'name', u.name) order by u.name) from job_assignments ja join "user" u on u.id = ja.user_id where ja.job_id = ${q(jobs.id)} and ja.active), '[]'::json)`;
const serviceColor = sql<string | null>`(select s.color from job_items ji join services s on s.id = ji.service_id where ji.job_id = ${q(jobs.id)} order by ji.sort_order limit 1)`;
const itemCount = sql<number>`(select count(*)::int from job_items ji where ji.job_id = ${q(jobs.id)})`;
const addressText = sql<string | null>`(select concat_ws(', ', a.line1, a.city) from addresses a where a.id = ${q(jobs.addressId)})`;
// The job address's map pin; null when the job has no address or the address has no pin.
const addressLat = sql<number | null>`(select a.lat from addresses a where a.id = ${q(jobs.addressId)})`;
const addressLng = sql<number | null>`(select a.lng from addresses a where a.id = ${q(jobs.addressId)})`;

/** Jobs this actor may open: everything with jobs.view, only their own with jobs.view_assigned. */
export function visibilityFilter(actor: Actor): SQL | undefined {
  if (can(actor, "jobs.view")) return undefined;
  if (can(actor, "jobs.view_assigned"))
    return or(
      sql`exists (select 1 from job_assignments ja where ja.job_id = ${q(jobs.id)} and ja.user_id = ${actor.userId} and ja.active)`,
      eq(jobs.salespersonId, actor.userId!),
      eq(jobs.createdBy, actor.userId!),
    );
  return sql`false`;
}

function jobListSelect() {
  return {
    id: jobs.id,
    number: jobs.number,
    title: jobs.title,
    status: jobs.status,
    startsAt: jobs.startsAt,
    endsAt: jobs.endsAt,
    customerId: jobs.customerId,
    customerName: customers.displayName,
    customerPhone: customers.phone,
    address: addressText,
    lat: addressLat,
    lng: addressLng,
    totalCents: jobs.totalCents,
    paymentStatus: jobs.paymentStatus,
    crewId: jobs.crewId,
    indicators: jobs.indicators,
    assignees: assigneeAgg,
    color: serviceColor,
    itemCount,
    completedAt: jobs.completedAt,
  };
}

export type JobListRow = Awaited<ReturnType<typeof listJobs>>["rows"][number];

export async function listJobs(
  actor: Actor,
  f: { q?: string; status?: string[]; from?: Date; to?: Date; customerId?: string; assigneeId?: string; page?: number; pageSize?: number; sort?: "upcoming" | "recent" } = {},
) {
  assertCan(actor, ["jobs.view", "jobs.view_assigned"]);
  const pageSize = Math.min(f.pageSize ?? 50, 200);
  const page = Math.max(1, f.page ?? 1);
  return query(actor, null, async (tx) => {
    const conds: (SQL | undefined)[] = [eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt), visibilityFilter(actor)];
    if (f.status?.length) conds.push(inArray(jobs.status, f.status as never[]));
    if (f.from) conds.push(gte(jobs.startsAt, f.from));
    if (f.to) conds.push(lt(jobs.startsAt, f.to));
    if (f.customerId) conds.push(eq(jobs.customerId, f.customerId));
    if (f.assigneeId) conds.push(sql`exists (select 1 from job_assignments ja where ja.job_id = ${q(jobs.id)} and ja.user_id = ${f.assigneeId} and ja.active)`);
    if (f.q?.trim()) {
      const q = f.q.trim();
      conds.push(or(ilike(customers.displayName, `%${q}%`), ilike(jobs.title, `%${q}%`), /^\d+$/.test(q) ? eq(jobs.number, Number(q)) : undefined));
    }
    const where = and(...conds);
    const rows = await tx
      .select(jobListSelect())
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .where(where)
      .orderBy(...(f.sort === "recent" ? [desc(jobs.createdAt)] : [sql`${jobs.startsAt} asc nulls first`, asc(jobs.number)]))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(jobs).innerJoin(customers, eq(customers.id, jobs.customerId)).where(where);
    return { rows, total, page, pageSize };
  });
}

/** Jobs overlapping a time range plus all unscheduled jobs — powers every calendar view. */
export async function calendarJobs(actor: Actor, from: Date, to: Date) {
  assertCan(actor, ["calendar.view"]);
  return query(actor, null, async (tx) => {
    const vis = visibilityFilter(actor);
    const scheduled = await tx
      .select(jobListSelect())
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .where(and(eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt), vis, lt(jobs.startsAt, to), gt(jobs.endsAt, from), sql`${jobs.status} <> 'cancelled'`))
      .orderBy(asc(jobs.startsAt));
    const unscheduled = await tx
      .select(jobListSelect())
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .where(and(eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt), vis, eq(jobs.status, "unscheduled")))
      .orderBy(asc(jobs.createdAt))
      .limit(200);
    return { scheduled, unscheduled };
  });
}

/** Statuses that still need a drive: booked, on the way or under way. */
const ROUTE_STATUSES = ["scheduled", "rescheduled", "en_route", "started"] as const;

/**
 * Jobs starting in [from, to) that someone still has to drive to, in booked order, for the route planner.
 * Read-only: planning a route never moves a job.
 */
export async function routeJobs(actor: Actor, from: Date, to: Date) {
  return query(actor, "calendar.view", (tx) =>
    tx
      .select(jobListSelect())
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .where(
        and(
          eq(jobs.organizationId, actor.organizationId),
          isNull(jobs.deletedAt),
          visibilityFilter(actor),
          gte(jobs.startsAt, from),
          lt(jobs.startsAt, to),
          inArray(jobs.status, [...ROUTE_STATUSES]),
        ),
      )
      .orderBy(asc(jobs.startsAt), asc(jobs.number))
      .limit(500),
  );
}

export async function getJob(actor: Actor, id: string) {
  assertCan(actor, ["jobs.view", "jobs.view_assigned"]);
  return query(actor, null, async (tx) => {
    const [row] = await tx
      .select({ job: jobs, customer: customers, address: addresses, crewName: crews.name })
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .leftJoin(addresses, eq(addresses.id, jobs.addressId))
      .leftJoin(crews, eq(crews.id, jobs.crewId))
      .where(and(eq(jobs.id, id), eq(jobs.organizationId, actor.organizationId), isNull(jobs.deletedAt), visibilityFilter(actor)));
    if (!row) throw notFound("Job");
    const [items, checklist, history, assignees] = await Promise.all([
      tx.select({ item: jobItems, serviceColor: services.color }).from(jobItems).leftJoin(services, eq(services.id, jobItems.serviceId)).where(eq(jobItems.jobId, id)).orderBy(asc(jobItems.sortOrder)),
      tx.select().from(jobChecklistItems).where(eq(jobChecklistItems.jobId, id)).orderBy(asc(jobChecklistItems.sortOrder)),
      tx
        .select({ h: jobStatusHistory, byName: user.name })
        .from(jobStatusHistory)
        .leftJoin(user, eq(user.id, jobStatusHistory.changedBy))
        .where(eq(jobStatusHistory.jobId, id))
        .orderBy(desc(jobStatusHistory.at)),
      tx
        .select({ userId: jobAssignments.userId, name: user.name, active: jobAssignments.active })
        .from(jobAssignments)
        .innerJoin(user, eq(user.id, jobAssignments.userId))
        .where(eq(jobAssignments.jobId, id)),
    ]);
    const showPrices = can(actor, "jobs.view_prices") || can(actor, "jobs.view") || can(actor, "invoices.view");
    return { ...row, items: items.map((i) => ({ ...i.item, serviceColor: i.serviceColor })), checklist, history, assignees, showPrices };
  });
}

/** Assignable people: active members with field-capable roles first. */
export async function assignableMembers(actor: Actor) {
  return query(actor, null, (tx) =>
    tx
      .select({ userId: memberships.userId, name: user.name, color: memberships.color })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.status, "active")))
      .orderBy(asc(user.name)),
  );
}

export async function listCrews(actor: Actor) {
  return query(actor, null, async (tx) => {
    const rows = await tx.select().from(crews).where(and(eq(crews.organizationId, actor.organizationId), eq(crews.active, true))).orderBy(asc(crews.name));
    const members = rows.length
      ? await tx
          .select({ crewId: crewMembers.crewId, userId: crewMembers.userId, name: user.name, isLead: crewMembers.isLead })
          .from(crewMembers)
          .innerJoin(user, eq(user.id, crewMembers.userId))
          .where(inArray(crewMembers.crewId, rows.map((r) => r.id)))
      : [];
    return rows.map((r) => ({ ...r, members: members.filter((m) => m.crewId === r.id) }));
  });
}

export const upsertCrew = defineCommand({
  name: "crews.upsert",
  permission: "team.manage",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1).max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), memberIds: z.array(z.uuid()).max(20), leadId: uuidOrNull }),
  run: async ({ tx, actor }, input) => {
    await assertActiveMembers(tx, actor.organizationId, input.memberIds);
    let id = input.id;
    if (id) {
      const res = await tx.update(crews).set({ name: input.name, color: input.color }).where(and(eq(crews.id, id), eq(crews.organizationId, actor.organizationId))).returning({ id: crews.id });
      if (!res.length) throw notFound("Crew");
      await tx.delete(crewMembers).where(eq(crewMembers.crewId, id));
    } else {
      [{ id }] = await tx.insert(crews).values({ organizationId: actor.organizationId, name: input.name, color: input.color }).returning({ id: crews.id });
    }
    if (input.memberIds.length) {
      await tx.insert(crewMembers).values(input.memberIds.map((u) => ({ organizationId: actor.organizationId, crewId: id!, userId: u, isLead: u === input.leadId })));
    }
    return { id: id! };
  },
});

export const archiveCrew = defineCommand({
  name: "crews.archive",
  permission: "team.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.update(crews).set({ active: false }).where(and(eq(crews.id, input.id), eq(crews.organizationId, actor.organizationId)));
  },
});

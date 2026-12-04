import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { availability, employeeProfiles, memberships, payRates, payStubLines, roles, shifts, timeEntries, timeOff, user, workDays } from "@/server/db/schema";
import { todayIso } from "@/lib/dates";
import { decrypt, encrypt, isValidSin } from "@/server/security/crypto";
import { defineCommand, query } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { forbidden, invalid, notFound, precondition } from "../_core/errors";
import { boolish, moneyInput, optText, uuidOrNull } from "../_core/schemas";

// ---------- Employee profile ----------

async function assertMember(tx: Tx, orgId: string, userId: string) {
  const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId)));
  if (!m) throw notFound("Team member");
}

export async function getEmployeeProfile(actor: Actor, userId: string) {
  const self = userId === actor.userId;
  if (!self) assertCan(actor, ["payroll.view", "team.manage"]);
  return query(actor, null, async (tx) => {
    const [p] = await tx.select().from(employeeProfiles).where(and(eq(employeeProfiles.organizationId, actor.organizationId), eq(employeeProfiles.userId, userId)));
    if (!p) return null;
    const { sinEncrypted, ...rest } = p;
    return { ...rest, hasSin: !!sinEncrypted, sin: can(actor, "payroll.sensitive_view") && sinEncrypted ? decrypt(sinEncrypted) : null };
  });
}

const profileInput = z.object({
  userId: z.uuid(),
  province: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Choose a province"),
  employeeNumber: optText(40),
  hireDate: z.union([z.iso.date(), z.literal(""), z.null()]).optional().transform((v) => v || null),
  birthDate: z.union([z.iso.date(), z.literal(""), z.null()]).optional().transform((v) => v || null),
  sin: z.string().optional().nullable(),
  td1Federal: z.union([z.string(), z.number(), z.null()]).optional(),
  td1Provincial: z.union([z.string(), z.number(), z.null()]).optional(),
  additionalTax: moneyInput.optional().default(0),
  cppExempt: boolish.default(false),
  eiExempt: boolish.default(false),
  vacationPercent: z.union([z.string(), z.number(), z.null()]).optional(),
});

const optCents = (v: unknown) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) throw invalid("Enter a valid amount");
  return Math.round(n * 100);
};

/** Payroll managers edit anyone; employees may set their own province, SIN and TD1 claims. */
export const saveEmployeeProfile = defineCommand({
  name: "people.saveProfile",
  permission: null,
  input: profileInput,
  run: async ({ tx, actor, emit }, input) => {
    const self = input.userId === actor.userId;
    const manager = can(actor, "payroll.run") || can(actor, "team.manage");
    if (!self && !manager) throw forbidden();
    await assertMember(tx, actor.organizationId, input.userId);
    const [cur] = await tx.select().from(employeeProfiles).where(and(eq(employeeProfiles.organizationId, actor.organizationId), eq(employeeProfiles.userId, input.userId)));
    let sinEncrypted = cur?.sinEncrypted ?? null;
    let sinLast3 = cur?.sinLast3 ?? null;
    if (input.sin && input.sin.trim()) {
      const digits = input.sin.replace(/\D/g, "");
      if (!isValidSin(digits)) throw invalid("That SIN isn't valid", { sin: ["Check the 9 digits"] });
      sinEncrypted = encrypt(digits);
      sinLast3 = digits.slice(-3);
    }
    const values = {
      province: input.province,
      td1FederalClaimCents: optCents(input.td1Federal),
      td1ProvincialClaimCents: optCents(input.td1Provincial),
      sinEncrypted,
      sinLast3,
      ...(manager
        ? {
            employeeNumber: input.employeeNumber,
            hireDate: input.hireDate,
            birthDate: input.birthDate,
            additionalTaxCents: input.additionalTax,
            cppExempt: input.cppExempt,
            eiExempt: input.eiExempt,
            vacationPayBps: input.vacationPercent === undefined || input.vacationPercent === null || input.vacationPercent === "" ? null : Math.round(Number(input.vacationPercent) * 100),
          }
        : {}),
    };
    if (cur) await tx.update(employeeProfiles).set(values).where(eq(employeeProfiles.id, cur.id));
    else await tx.insert(employeeProfiles).values({ organizationId: actor.organizationId, userId: input.userId, ...values });
    await emit({ type: "employee.profile_updated", entityType: "user", entityId: input.userId });
  },
});

/** Used at invitation acceptance: records the province of employment the new hire chose. */
export async function setInitialProvince(tx: Tx, organizationId: string, userId: string, province: string) {
  await tx.insert(employeeProfiles).values({ organizationId, userId, province }).onConflictDoUpdate({ target: [employeeProfiles.organizationId, employeeProfiles.userId], set: { province } });
}

// ---------- Pay rates (history, never overwritten) ----------

export const PAY_KINDS = ["hourly", "per_job", "job_percent", "commission_percent", "minimum_hourly"] as const;
type PayKind = (typeof PAY_KINDS)[number];

function parseRate(v: string | number) {
  const n = Number(String(v).replace(/[$,%\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100); // cents, or basis points
}

/**
 * Starts a new rate (or ends the current one when amount is null). A rate that no pay stub has used yet is
 * corrected in place when the start date is the same, so fixing a typo doesn't leave a one-day rate in the history.
 * Returns whether anything changed.
 */
async function applyRate(tx: Tx, actor: Actor, userId: string, kind: PayKind, amount: number | null, effectiveFrom: string, note?: string | null) {
  const [open] = await tx
    .select()
    .from(payRates)
    .where(and(eq(payRates.organizationId, actor.organizationId), eq(payRates.userId, userId), eq(payRates.kind, kind), isNull(payRates.effectiveTo)));
  if (open && amount === open.amount) return false;
  if (!open && amount === null) return false;
  if (open) {
    const [used] = await tx.select({ id: payStubLines.id }).from(payStubLines).where(eq(payStubLines.payRateId, open.id)).limit(1);
    if (!used && effectiveFrom === open.effectiveFrom) {
      if (amount === null) await tx.delete(payRates).where(eq(payRates.id, open.id));
      else await tx.update(payRates).set({ amount, effectiveFrom, note: note ?? open.note }).where(eq(payRates.id, open.id));
      return true;
    }
    if (effectiveFrom <= open.effectiveFrom) throw precondition(`The current rate started ${open.effectiveFrom} and has been paid. Choose a later start date — past pay isn't changed.`);
    await tx.update(payRates).set({ effectiveTo: effectiveFrom }).where(eq(payRates.id, open.id));
  }
  if (amount !== null) await tx.insert(payRates).values({ organizationId: actor.organizationId, userId, kind, amount, effectiveFrom, note, createdBy: actor.userId });
  return true;
}

export const setPayRate = defineCommand({
  name: "people.setPayRate",
  permission: "payroll.run",
  input: z.object({
    userId: z.uuid(),
    kind: z.enum(PAY_KINDS),
    amount: z.union([z.string(), z.number()]),
    effectiveFrom: z.iso.date(),
    note: optText(200),
  }),
  run: async ({ tx, actor, emit }, input) => {
    await assertMember(tx, actor.organizationId, input.userId);
    const amount = parseRate(input.amount);
    if (amount === null) throw invalid("Enter a valid rate", { amount: ["Enter a valid rate"] });
    await applyRate(tx, actor, input.userId, input.kind, amount, input.effectiveFrom, input.note);
    await emit({ type: "employee.pay_rate_set", entityType: "user", entityId: input.userId, payload: { kind: input.kind, amount, effectiveFrom: input.effectiveFrom } });
  },
});

/** Sets all of one person's pay at once. A blank field means no rate of that kind from the start date. */
export const setPay = defineCommand({
  name: "people.setPay",
  permission: "payroll.run",
  input: z.object({
    userId: z.uuid(),
    effectiveFrom: z.iso.date(),
    hourly: z.string().optional(),
    minimum_hourly: z.string().optional(),
    job_percent: z.string().optional(),
    commission_percent: z.string().optional(),
    per_job: z.string().optional(),
  }),
  run: async ({ tx, actor, emit }, input) => {
    await assertMember(tx, actor.organizationId, input.userId);
    const errors: Record<string, string[]> = {};
    const values = new Map<PayKind, number | null>();
    for (const k of PAY_KINDS) {
      const raw = input[k]?.trim() ?? "";
      if (raw === "") values.set(k, null);
      else {
        const n = parseRate(raw);
        if (n === null) errors[k] = ["Enter a number, or leave it blank"];
        else if ((k === "job_percent" || k === "commission_percent") && n > 10000) errors[k] = ["Can't be more than 100%"];
        else values.set(k, n);
      }
    }
    if (Object.keys(errors).length) throw invalid("Check the highlighted fields", errors);
    let changed = 0;
    for (const [k, v] of values) if (await applyRate(tx, actor, input.userId, k, v, input.effectiveFrom)) changed++;
    if (changed) await emit({ type: "employee.pay_rate_set", entityType: "user", entityId: input.userId, payload: { effectiveFrom: input.effectiveFrom, rates: Object.fromEntries(values) } });
    return { changed };
  },
});

/** Everyone's current pay, for the Team pay table. */
export async function teamPay(actor: Actor, today = todayIso(actor.timezone)) {
  assertCan(actor, "payroll.view");
  return query(actor, null, async (tx) => {
    const people = await tx
      .select({ userId: memberships.userId, name: user.name, role: roles.name })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .leftJoin(roles, eq(roles.id, memberships.roleId))
      .where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.status, "active")))
      .orderBy(asc(user.name));
    const rates = await tx.select().from(payRates).where(eq(payRates.organizationId, actor.organizationId));
    return people.map((p) => {
      const mine = rates.filter((r) => r.userId === p.userId);
      const cur = Object.fromEntries(PAY_KINDS.map((k) => [k, rateOn(mine, k, today)?.amount ?? null])) as Record<PayKind, number | null>;
      return { userId: p.userId, name: p.name, role: p.role, rates: cur };
    });
  });
}

export const endPayRate = defineCommand({
  name: "people.endPayRate",
  permission: "payroll.run",
  input: z.object({ rateId: z.uuid(), endDate: z.iso.date() }),
  run: async ({ tx, actor }, input) => {
    const [r] = await tx.select().from(payRates).where(and(eq(payRates.id, input.rateId), eq(payRates.organizationId, actor.organizationId)));
    if (!r) throw notFound("Pay rate");
    if (r.effectiveTo) throw precondition("This rate has already ended.");
    if (input.endDate <= r.effectiveFrom) throw precondition("End date must be after the start date.");
    await tx.update(payRates).set({ effectiveTo: input.endDate }).where(eq(payRates.id, r.id));
  },
});

export async function listPayRates(actor: Actor, userId: string) {
  if (userId !== actor.userId) assertCan(actor, "payroll.view");
  return query(actor, null, (tx) =>
    tx.select().from(payRates).where(and(eq(payRates.organizationId, actor.organizationId), eq(payRates.userId, userId))).orderBy(asc(payRates.kind), desc(payRates.effectiveFrom)),
  );
}

/** The rate of `kind` in effect on `date` (YYYY-MM-DD), from a person's rate history. */
export function rateOn(rates: (typeof payRates.$inferSelect)[], kind: string, date: string) {
  return rates.find((r) => r.kind === kind && r.effectiveFrom <= date && (!r.effectiveTo || r.effectiveTo > date)) ?? null;
}

// ---------- Time clock ----------

export async function currentEntry(actor: Actor) {
  return query(actor, null, async (tx) => {
    const [e] = await tx.select().from(timeEntries).where(and(eq(timeEntries.organizationId, actor.organizationId), eq(timeEntries.userId, actor.userId!), isNull(timeEntries.clockOutAt)));
    return e ?? null;
  });
}

const loc = { lat: z.coerce.number().min(-90).max(90).optional().nullable(), lng: z.coerce.number().min(-180).max(180).optional().nullable() };

export const clockIn = defineCommand({
  name: "time.clockIn",
  permission: "team.time_clock",
  input: z.object({ jobId: uuidOrNull, ...loc }),
  run: async ({ tx, actor, emit }, input) => {
    const [open] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(and(eq(timeEntries.organizationId, actor.organizationId), eq(timeEntries.userId, actor.userId!), isNull(timeEntries.clockOutAt)));
    if (open) throw precondition("You're already clocked in.");
    const [e] = await tx
      .insert(timeEntries)
      .values({ organizationId: actor.organizationId, userId: actor.userId!, clockInAt: new Date(), jobId: input.jobId, inLat: input.lat ?? null, inLng: input.lng ?? null })
      .returning({ id: timeEntries.id });
    await emit({ type: "time.clocked_in", entityType: "time_entry", entityId: e.id });
    return e;
  },
});

export const toggleBreak = defineCommand({
  name: "time.toggleBreak",
  permission: "team.time_clock",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    const [e] = await tx.select().from(timeEntries).where(and(eq(timeEntries.organizationId, actor.organizationId), eq(timeEntries.userId, actor.userId!), isNull(timeEntries.clockOutAt)));
    if (!e) throw precondition("You're not clocked in.");
    if (e.breakStartedAt) {
      const mins = Math.round((Date.now() - e.breakStartedAt.getTime()) / 60000);
      await tx.update(timeEntries).set({ breakStartedAt: null, breakMinutes: e.breakMinutes + mins }).where(eq(timeEntries.id, e.id));
      return { onBreak: false };
    }
    await tx.update(timeEntries).set({ breakStartedAt: new Date() }).where(eq(timeEntries.id, e.id));
    return { onBreak: true };
  },
});

export const clockOut = defineCommand({
  name: "time.clockOut",
  permission: "team.time_clock",
  input: z.object({ note: optText(500), ...loc }),
  run: async ({ tx, actor, emit }, input) => {
    const [e] = await tx.select().from(timeEntries).where(and(eq(timeEntries.organizationId, actor.organizationId), eq(timeEntries.userId, actor.userId!), isNull(timeEntries.clockOutAt)));
    if (!e) throw precondition("You're not clocked in.");
    const now = new Date();
    const extraBreak = e.breakStartedAt ? Math.round((now.getTime() - e.breakStartedAt.getTime()) / 60000) : 0;
    await tx
      .update(timeEntries)
      .set({ clockOutAt: now, breakStartedAt: null, breakMinutes: e.breakMinutes + extraBreak, outLat: input.lat ?? null, outLng: input.lng ?? null, note: input.note ?? e.note })
      .where(eq(timeEntries.id, e.id));
    await emit({ type: "time.clocked_out", entityType: "time_entry", entityId: e.id });
  },
});

const entryInput = z
  .object({
    userId: z.uuid(),
    clockInAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
    clockOutAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
    breakMinutes: z.coerce.number().int().min(0).max(24 * 60).default(0),
    note: optText(500),
  })
  .refine((v) => v.clockOutAt > v.clockInAt, { message: "Clock-out must be after clock-in", path: ["clockOutAt"] })
  .refine((v) => (v.clockOutAt.getTime() - v.clockInAt.getTime()) / 60000 > v.breakMinutes, { message: "Breaks are longer than the shift", path: ["breakMinutes"] });

export const addTimeEntry = defineCommand({
  name: "time.addManual",
  permission: "team.manage_time",
  input: entryInput,
  run: async ({ tx, actor }, input) => {
    await assertMember(tx, actor.organizationId, input.userId);
    const overlap = await tx
      .select({ id: timeEntries.id })
      .from(timeEntries)
      .where(and(eq(timeEntries.organizationId, actor.organizationId), eq(timeEntries.userId, input.userId), lt(timeEntries.clockInAt, input.clockOutAt), or(isNull(timeEntries.clockOutAt), sql`${timeEntries.clockOutAt} > ${input.clockInAt.toISOString()}`)));
    if (overlap.length) throw precondition("This overlaps another time entry for the same person.");
    const [e] = await tx
      .insert(timeEntries)
      .values({ organizationId: actor.organizationId, userId: input.userId, clockInAt: input.clockInAt, clockOutAt: input.clockOutAt, breakMinutes: input.breakMinutes, note: input.note, source: "manual", approvedAt: new Date(), approvedBy: actor.userId })
      .returning({ id: timeEntries.id });
    return e;
  },
});

export const editTimeEntry = defineCommand({
  name: "time.edit",
  permission: "team.manage_time",
  input: entryInput.and(z.object({ id: z.uuid() })),
  run: async ({ tx, actor }, input) => {
    const [e] = await tx.select().from(timeEntries).where(and(eq(timeEntries.id, input.id), eq(timeEntries.organizationId, actor.organizationId)));
    if (!e) throw notFound("Time entry");
    if (e.lockedByPayRunId) throw precondition("This time was already paid in an approved pay run. Add an adjustment to the next pay run instead.");
    await tx.update(timeEntries).set({ clockInAt: input.clockInAt, clockOutAt: input.clockOutAt, breakMinutes: input.breakMinutes, note: input.note, approvedAt: new Date(), approvedBy: actor.userId }).where(eq(timeEntries.id, e.id));
  },
});

export const approveTimeEntries = defineCommand({
  name: "time.approve",
  permission: "team.manage_time",
  input: z.object({ ids: z.array(z.uuid()).min(1) }),
  run: async ({ tx, actor }, input) => {
    await tx
      .update(timeEntries)
      .set({ approvedAt: new Date(), approvedBy: actor.userId })
      .where(and(eq(timeEntries.organizationId, actor.organizationId), sql`${timeEntries.id} = any(${input.ids})`, isNull(timeEntries.approvedAt), sql`${timeEntries.clockOutAt} is not null`));
  },
});

export function paidMinutes(e: { clockInAt: Date; clockOutAt: Date | null; breakMinutes: number }) {
  if (!e.clockOutAt) return 0;
  return Math.max(0, Math.round((e.clockOutAt.getTime() - e.clockInAt.getTime()) / 60000) - e.breakMinutes);
}

export async function listTimeEntries(actor: Actor, f: { userId?: string; from: Date; to: Date }) {
  const mineOnly = !can(actor, "team.manage_time") && !can(actor, "payroll.view");
  return query(actor, null, (tx) =>
    tx
      .select({ entry: timeEntries, name: user.name })
      .from(timeEntries)
      .innerJoin(user, eq(user.id, timeEntries.userId))
      .where(
        and(
          eq(timeEntries.organizationId, actor.organizationId),
          mineOnly ? eq(timeEntries.userId, actor.userId!) : f.userId ? eq(timeEntries.userId, f.userId) : undefined,
          gte(timeEntries.clockInAt, f.from),
          lt(timeEntries.clockInAt, f.to),
        ),
      )
      .orderBy(desc(timeEntries.clockInAt)),
  );
}

// ---------- Availability, time off, shifts ----------

export const setAvailability = defineCommand({
  name: "people.setAvailability",
  permission: null,
  input: z.object({ userId: z.uuid(), slots: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) })).max(21) }),
  run: async ({ tx, actor }, input) => {
    if (input.userId !== actor.userId) assertCan(actor, "team.manage");
    await assertMember(tx, actor.organizationId, input.userId);
    for (const s of input.slots) if (s.end <= s.start) throw invalid("End time must be after start time");
    await tx.delete(availability).where(and(eq(availability.organizationId, actor.organizationId), eq(availability.userId, input.userId)));
    if (input.slots.length) await tx.insert(availability).values(input.slots.map((s) => ({ organizationId: actor.organizationId, userId: input.userId, weekday: s.weekday, startTime: s.start, endTime: s.end })));
  },
});

// ---------- Days someone can work ----------

const hhmm = z.string().regex(/^\d{2}:\d{2}$/, "Use a time like 09:00");

export const addWorkDays = defineCommand({
  name: "people.addWorkDays",
  permission: null,
  input: z
    .object({
      userId: z.uuid().optional(),
      days: z.array(z.iso.date()).min(1, "Pick at least one day").max(62),
      start: hhmm.nullable(),
      end: hhmm.nullable(),
      note: optText(200),
    })
    .refine((v) => !v.start || !v.end || v.end > v.start, { message: "End time must be after start time", path: ["end"] }),
  run: async ({ tx, actor, emit }, input) => {
    const userId = input.userId ?? actor.userId!;
    if (userId !== actor.userId) assertCan(actor, "team.manage");
    await assertMember(tx, actor.organizationId, userId);
    const today = todayIso(actor.timezone);
    const days = [...new Set(input.days)].filter((d) => d >= today).sort();
    if (!days.length) throw invalid("Those days have already gone by");
    await tx
      .insert(workDays)
      .values(days.map((day) => ({ organizationId: actor.organizationId, userId, day, startTime: input.start, endTime: input.end, note: input.note, createdBy: actor.userId })))
      .onConflictDoUpdate({ target: [workDays.organizationId, workDays.userId, workDays.day], set: { startTime: sql`excluded.start_time`, endTime: sql`excluded.end_time`, note: sql`excluded.note`, updatedAt: new Date() } });
    if (userId === actor.userId) await emit({ type: "availability.added", entityType: "user", entityId: userId, payload: { userId, days } });
    return { count: days.length };
  },
});

export const removeWorkDays = defineCommand({
  name: "people.removeWorkDays",
  permission: null,
  input: z.object({ userId: z.uuid().optional(), days: z.array(z.iso.date()).min(1).max(62) }),
  run: async ({ tx, actor }, input) => {
    const userId = input.userId ?? actor.userId!;
    if (userId !== actor.userId) assertCan(actor, "team.manage");
    await tx.delete(workDays).where(and(eq(workDays.organizationId, actor.organizationId), eq(workDays.userId, userId), inArray(workDays.day, input.days)));
  },
});

export type DayState = { kind: "added" | "usual" | "off" | "requested"; start: string | null; end: string | null; note: string | null };

/**
 * What each date looks like for each person: a day they added, their usual weekly hours,
 * or time off (approved, or still waiting). Time off wins over everything else.
 */
export async function availabilityGrid(actor: Actor, opts: { userId?: string; from: string; to: string }) {
  const one = opts.userId;
  if (!one || one !== actor.userId) assertCan(actor, ["team.view", "team.manage"]);
  return query(actor, null, async (tx) => {
    const org = actor.organizationId;
    const who = one ? eq(availability.userId, one) : undefined;
    const [weekly, added, off] = await Promise.all([
      tx.select().from(availability).where(and(eq(availability.organizationId, org), who)),
      tx.select().from(workDays).where(and(eq(workDays.organizationId, org), one ? eq(workDays.userId, one) : undefined, gte(workDays.day, opts.from), lte(workDays.day, opts.to))),
      tx.select().from(timeOff).where(and(eq(timeOff.organizationId, org), one ? eq(timeOff.userId, one) : undefined, lte(timeOff.startsOn, opts.to), gte(timeOff.endsOn, opts.from), sql`${timeOff.status} <> 'declined'`)),
    ]);
    const grid = new Map<string, Map<string, DayState>>();
    const put = (u: string, d: string, s: DayState) => {
      if (!grid.has(u)) grid.set(u, new Map());
      grid.get(u)!.set(d, s);
    };
    const t5 = (x: string | null) => (x ? x.slice(0, 5) : null);
    for (const d of eachIsoDay(opts.from, opts.to)) {
      const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
      for (const w of weekly) if (w.weekday === wd) put(w.userId, d, { kind: "usual", start: t5(w.startTime), end: t5(w.endTime), note: null });
    }
    for (const a of added) put(a.userId, a.day, { kind: "added", start: t5(a.startTime), end: t5(a.endTime), note: a.note });
    for (const o of off)
      for (const d of eachIsoDay(o.startsOn < opts.from ? opts.from : o.startsOn, o.endsOn > opts.to ? opts.to : o.endsOn))
        put(o.userId, d, { kind: o.status === "approved" ? "off" : "requested", start: null, end: null, note: o.reason });
    const weeklyByUser = new Map<string, { weekday: number; start: string; end: string }[]>();
    for (const w of weekly) weeklyByUser.set(w.userId, [...(weeklyByUser.get(w.userId) ?? []), { weekday: w.weekday, start: t5(w.startTime)!, end: t5(w.endTime)! }]);
    return { grid, weekly: weeklyByUser };
  });
}

function* eachIsoDay(from: string, to: string) {
  for (let t = Date.parse(`${from}T12:00:00Z`), end = Date.parse(`${to}T12:00:00Z`); t <= end; t += 86_400_000) yield new Date(t).toISOString().slice(0, 10);
}

export const requestTimeOff = defineCommand({
  name: "people.requestTimeOff",
  permission: null,
  input: z.object({ userId: z.uuid().optional(), startsOn: z.iso.date(), endsOn: z.iso.date(), reason: optText(300) }).refine((v) => v.endsOn >= v.startsOn, { message: "End date is before start date", path: ["endsOn"] }),
  run: async ({ tx, actor, emit }, input) => {
    const userId = input.userId ?? actor.userId!;
    const manager = can(actor, "team.manage");
    if (userId !== actor.userId && !manager) throw forbidden();
    const [t] = await tx
      .insert(timeOff)
      .values({ organizationId: actor.organizationId, userId, startsOn: input.startsOn, endsOn: input.endsOn, reason: input.reason, status: manager ? "approved" : "requested", decidedBy: manager ? actor.userId : null })
      .returning({ id: timeOff.id });
    await emit({ type: manager ? "time_off.approved" : "time_off.requested", entityType: "time_off", entityId: t.id, payload: { userId } });
    return t;
  },
});

export const decideTimeOff = defineCommand({
  name: "people.decideTimeOff",
  permission: "team.manage",
  input: z.object({ id: z.uuid(), approve: z.boolean() }),
  run: async ({ tx, actor, emit }, input) => {
    const [t] = await tx.update(timeOff).set({ status: input.approve ? "approved" : "declined", decidedBy: actor.userId }).where(and(eq(timeOff.id, input.id), eq(timeOff.organizationId, actor.organizationId))).returning();
    if (!t) throw notFound("Request");
    await emit({ type: input.approve ? "time_off.approved" : "time_off.declined", entityType: "time_off", entityId: t.id, payload: { userId: t.userId } });
  },
});

export const createShift = defineCommand({
  name: "people.createShift",
  permission: "team.manage",
  input: z
    .object({ userId: z.uuid(), startsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)), endsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)), note: optText(200) })
    .refine((v) => v.endsAt > v.startsAt, { message: "Shift must end after it starts", path: ["endsAt"] }),
  run: async ({ tx, actor }, input) => {
    await assertMember(tx, actor.organizationId, input.userId);
    const [s] = await tx.insert(shifts).values({ organizationId: actor.organizationId, ...input, createdBy: actor.userId }).returning({ id: shifts.id });
    return s;
  },
});

export const deleteShift = defineCommand({
  name: "people.deleteShift",
  permission: "team.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.delete(shifts).where(and(eq(shifts.id, input.id), eq(shifts.organizationId, actor.organizationId)));
  },
});

export async function teamSchedule(actor: Actor, from: Date, to: Date, fromDate: string, toDate: string) {
  assertCan(actor, ["team.view", "team.time_clock"]);
  return query(actor, null, async (tx) => {
    const [av, off, sh] = await Promise.all([
      tx.select().from(availability).where(eq(availability.organizationId, actor.organizationId)),
      tx.select().from(timeOff).where(and(eq(timeOff.organizationId, actor.organizationId), lte(timeOff.startsOn, toDate), gte(timeOff.endsOn, fromDate))),
      tx.select().from(shifts).where(and(eq(shifts.organizationId, actor.organizationId), lt(shifts.startsAt, to), sql`${shifts.endsAt} > ${from.toISOString()}`)),
    ]);
    return { availability: av, timeOff: off, shifts: sh };
  });
}

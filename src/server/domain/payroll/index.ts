import "server-only";
import { q } from "@/server/db/qualified";
import { z } from "zod";
import { addDays, addMonths, differenceInCalendarYears, format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import {
  employeeProfiles,
  jobAssignments,
  jobs,
  memberships,
  organizations,
  payAdjustments,
  payRates,
  payRuns,
  payStubLines,
  payStubs,
  payrollRuleSets,
  remittances,
  timeEntries,
  user,
} from "@/server/db/schema";
import { assertRuleSet, calculateDeductions, vacationBps, type RuleSet } from "@/server/payroll/engine";
import { defineCommand, query } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { optText, webUrl } from "../_core/schemas";
import { post } from "../ledger";
import { paidMinutes, rateOn } from "../people";

export const PERIODS_PER_YEAR: Record<string, number> = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };

// ---------- Rule sets ----------

export async function listRuleSets(actor: Actor) {
  return query(actor, ["payroll.view", "settings.manage"], (tx) =>
    tx
      .select({ r: payrollRuleSets, verifiedByName: user.name })
      .from(payrollRuleSets)
      .leftJoin(user, eq(user.id, payrollRuleSets.verifiedBy))
      .where(eq(payrollRuleSets.organizationId, actor.organizationId))
      .orderBy(asc(payrollRuleSets.jurisdiction), desc(payrollRuleSets.effectiveFrom)),
  );
}

const ruleSetInput = z.object({
  id: z.uuid().optional(),
  jurisdiction: z.string().trim().toUpperCase().regex(/^(CA|[A-Z]{2})$/),
  effectiveFrom: z.iso.date(),
  edition: z.string().trim().min(3, "Name the edition, e.g. T4127 January 2027").max(120),
  parameters: z.record(z.string(), z.unknown()),
  sourceUrl: z.union([webUrl(), z.literal("")]).optional().transform((v) => v || null),
});

/** Saving (or changing) a rule set clears its verification: a person must re-check it against the CRA guide. */
export const saveRuleSet = defineCommand({
  name: "payroll.saveRuleSet",
  permission: "payroll.run",
  input: ruleSetInput,
  run: async ({ tx, actor }, input) => {
    const values = { organizationId: actor.organizationId, jurisdiction: input.jurisdiction, effectiveFrom: input.effectiveFrom, edition: input.edition, parameters: input.parameters, sourceUrl: input.sourceUrl, verifiedAt: null, verifiedBy: null, createdBy: actor.userId };
    if (input.id) {
      await tx.update(payrollRuleSets).set(values).where(and(eq(payrollRuleSets.id, input.id), eq(payrollRuleSets.organizationId, actor.organizationId)));
      return { id: input.id };
    }
    const [r] = await tx.insert(payrollRuleSets).values(values).onConflictDoUpdate({ target: [payrollRuleSets.organizationId, payrollRuleSets.jurisdiction, payrollRuleSets.effectiveFrom], set: values }).returning({ id: payrollRuleSets.id });
    return r;
  },
});

export const verifyRuleSet = defineCommand({
  name: "payroll.verifyRuleSet",
  permission: "payroll.approve",
  input: z.object({ id: z.uuid(), confirm: z.literal(true, { error: "Confirm you checked these numbers against the CRA guide" }) }),
  run: async ({ tx, actor, emit }, input) => {
    const [r] = await tx.select().from(payrollRuleSets).where(and(eq(payrollRuleSets.id, input.id), eq(payrollRuleSets.organizationId, actor.organizationId)));
    if (!r) throw notFound("Rule set");
    await tx.update(payrollRuleSets).set({ verifiedAt: new Date(), verifiedBy: actor.userId }).where(eq(payrollRuleSets.id, r.id));
    await emit({ type: "payroll.rule_set_verified", entityType: "payroll_rule_set", entityId: r.id, payload: { jurisdiction: r.jurisdiction, edition: r.edition } });
  },
});

async function verifiedRules(tx: Tx, orgId: string, province: string, onDate: string): Promise<{ rules: RuleSet; keys: string[] } | { missing: string[] }> {
  const pick = async (j: string) =>
    (
      await tx
        .select()
        .from(payrollRuleSets)
        .where(and(eq(payrollRuleSets.organizationId, orgId), eq(payrollRuleSets.jurisdiction, j), lte(payrollRuleSets.effectiveFrom, onDate), sql`${payrollRuleSets.verifiedAt} is not null`))
        .orderBy(desc(payrollRuleSets.effectiveFrom))
        .limit(1)
    )[0];
  const [fed, prov] = await Promise.all([pick("CA"), pick(province)]);
  const missing: string[] = [];
  if (!fed) missing.push("federal, CPP and EI (CA)");
  if (!prov) missing.push(`provincial (${province})`);
  if (missing.length) return { missing };
  const p = fed!.parameters as Partial<RuleSet>;
  const rules = { federal: p.federal, cpp: p.cpp, ei: p.ei, provincial: (prov!.parameters as { provincial: RuleSet["provincial"] }).provincial } as RuleSet;
  try {
    assertRuleSet(rules);
  } catch (e) {
    return { missing: [e instanceof Error ? e.message : "incomplete rule set"] };
  }
  return { rules, keys: [`CA:${fed!.edition}`, `${province}:${prov!.edition}`] };
}

// ---------- Earnings ----------

type Line = { kind: string; description: string; quantity: number | null; rate: number | null; amountCents: number; timeEntryId?: string; jobId?: string; payRateId?: string };

/** Gross earnings for one person and period, each line using the rate in effect on the day the work happened. */
export async function computeEarnings(tx: Tx, orgId: string, tz: string, userId: string, start: string, endInclusive: string) {
  const from = new Date(new TZDate(`${start}T00:00:00`, tz).getTime());
  const to = new Date(new TZDate(`${format(addDays(parseISO(endInclusive), 1), "yyyy-MM-dd")}T00:00:00`, tz).getTime());
  const rates = await tx.select().from(payRates).where(and(eq(payRates.organizationId, orgId), eq(payRates.userId, userId)));
  const day = (d: Date) => format(new TZDate(d.getTime(), tz), "yyyy-MM-dd");
  const lines: Line[] = [];
  const problems: string[] = [];
  let minutes = 0;

  const entries = await tx
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.organizationId, orgId), eq(timeEntries.userId, userId), gte(timeEntries.clockInAt, from), lt(timeEntries.clockInAt, to)))
    .orderBy(asc(timeEntries.clockInAt));
  for (const e of entries) {
    if (!e.clockOutAt) {
      problems.push(`Still clocked in since ${day(e.clockInAt)}`);
      continue;
    }
    const m = paidMinutes(e);
    minutes += m;
    const r = rateOn(rates, "hourly", day(e.clockInAt));
    if (!r) {
      if (m > 0 && !rates.some((x) => x.kind === "per_job" || x.kind === "job_percent" || x.kind === "minimum_hourly" || x.kind === "commission_percent")) problems.push(`No hourly rate on ${day(e.clockInAt)}`);
      continue;
    }
    lines.push({ kind: "hourly", description: `${day(e.clockInAt)} · ${(m / 60).toFixed(2)} h`, quantity: Math.round((m / 60) * 100) / 100, rate: r.amount, amountCents: Math.round((m / 60) * r.amount), timeEntryId: e.id, payRateId: r.id });
  }

  const assigned = await tx
    .select({ job: jobs, crewSize: sql<number>`(select count(*)::int from job_assignments x where x.job_id = ${q(jobs.id)} and x.active)` })
    .from(jobs)
    .innerJoin(jobAssignments, and(eq(jobAssignments.jobId, jobs.id), eq(jobAssignments.userId, userId), eq(jobAssignments.active, true)))
    .where(and(eq(jobs.organizationId, orgId), eq(jobs.status, "completed"), isNull(jobs.deletedAt), gte(jobs.completedAt, from), lt(jobs.completedAt, to)));
  for (const { job, crewSize } of assigned) {
    const d = day(job.completedAt!);
    const flat = rateOn(rates, "per_job", d);
    if (flat) lines.push({ kind: "per_job", description: `Job #${job.number}`, quantity: 1, rate: flat.amount, amountCents: flat.amount, jobId: job.id, payRateId: flat.id });
    const pct = rateOn(rates, "job_percent", d);
    if (pct) {
      const share = (job.subtotalCents - job.discountCents) / Math.max(1, crewSize);
      lines.push({ kind: "job_percent", description: `Job #${job.number} · ${(pct.amount / 100).toFixed(2)}% of ${crewSize > 1 ? `1/${crewSize} share` : "job"}`, quantity: 1, rate: pct.amount, amountCents: Math.round((share * pct.amount) / 10000), jobId: job.id, payRateId: pct.id });
    }
  }

  const sold = await tx
    .select()
    .from(jobs)
    .where(and(eq(jobs.organizationId, orgId), eq(jobs.salespersonId, userId), eq(jobs.status, "completed"), isNull(jobs.deletedAt), gte(jobs.completedAt, from), lt(jobs.completedAt, to)));
  for (const job of sold) {
    const c = rateOn(rates, "commission_percent", day(job.completedAt!));
    if (c) lines.push({ kind: "commission", description: `Commission · job #${job.number}`, quantity: 1, rate: c.amount, amountCents: Math.round(((job.subtotalCents - job.discountCents) * c.amount) / 10000), jobId: job.id, payRateId: c.id });
  }

  // Guaranteed wage: if job pay and commission come to less than hours worked × the minimum, top it up.
  let floorCents = 0;
  let floorRate: (typeof rates)[number] | null = null;
  for (const e of entries) {
    if (!e.clockOutAt) continue;
    const r = rateOn(rates, "minimum_hourly", day(e.clockInAt));
    if (!r) continue;
    floorRate = r;
    floorCents += Math.round((paidMinutes(e) / 60) * r.amount);
  }
  const earned = lines.reduce((a, l) => a + l.amountCents, 0);
  if (floorRate && floorCents > earned) {
    lines.push({ kind: "minimum_topup", description: `Top-up to guaranteed wage (${(minutes / 60).toFixed(2)} h × $${(floorRate.amount / 100).toFixed(2)}/h)`, quantity: null, rate: floorRate.amount, amountCents: floorCents - earned, payRateId: floorRate.id });
  }

  return { lines, minutes, jobsCompleted: assigned.length, problems };
}

// ---------- Pay runs ----------

export const createPayRun = defineCommand({
  name: "payroll.createRun",
  permission: "payroll.run",
  input: z
    .object({ periodStart: z.iso.date(), periodEnd: z.iso.date(), payDate: z.iso.date(), frequency: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]) })
    .refine((v) => v.periodEnd >= v.periodStart, { message: "Period end is before the start", path: ["periodEnd"] })
    .refine((v) => v.payDate >= v.periodEnd, { message: "Pay date can't be before the period ends", path: ["payDate"] }),
  run: async ({ tx, actor, emit }, input) => {
    const [overlap] = await tx
      .select({ id: payRuns.id })
      .from(payRuns)
      .where(and(eq(payRuns.organizationId, actor.organizationId), ne(payRuns.status, "void"), lte(payRuns.periodStart, input.periodEnd), gte(payRuns.periodEnd, input.periodStart)));
    if (overlap) throw precondition("Another pay run already covers part of this period.");
    const [run] = await tx
      .insert(payRuns)
      .values({ organizationId: actor.organizationId, ...input, periodsPerYear: PERIODS_PER_YEAR[input.frequency], createdBy: actor.userId })
      .returning({ id: payRuns.id });
    await buildStubs(tx, actor, run.id);
    await emit({ type: "payroll.run_created", entityType: "pay_run", entityId: run.id });
    return run;
  },
});

export const recalculatePayRun = defineCommand({
  name: "payroll.recalculate",
  permission: "payroll.run",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [run] = await tx.select().from(payRuns).where(and(eq(payRuns.id, input.id), eq(payRuns.organizationId, actor.organizationId)));
    if (!run) throw notFound("Pay run");
    if (run.status !== "draft") throw precondition("Only draft pay runs can be recalculated.");
    await tx.delete(payStubs).where(eq(payStubs.payRunId, run.id));
    await buildStubs(tx, actor, run.id);
  },
});

async function buildStubs(tx: Tx, actor: Actor, runId: string) {
  const [run] = await tx.select().from(payRuns).where(eq(payRuns.id, runId));
  const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const people = await tx
    .select({ userId: memberships.userId, name: user.name, profile: employeeProfiles })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .leftJoin(employeeProfiles, and(eq(employeeProfiles.userId, memberships.userId), eq(employeeProfiles.organizationId, actor.organizationId)))
    .where(eq(memberships.organizationId, actor.organizationId));
  const ruleKeys = new Set<string>();
  const yearStart = `${run.payDate.slice(0, 4)}-01-01`;
  for (const p of people) {
    const earn = await computeEarnings(tx, actor.organizationId, org.timezone, p.userId, run.periodStart, run.periodEnd);
    const adjustments = await tx.select().from(payAdjustments).where(and(eq(payAdjustments.organizationId, actor.organizationId), eq(payAdjustments.userId, p.userId), eq(payAdjustments.payRunId, runId)));
    const base = earn.lines.reduce((s, l) => s + l.amountCents, 0);
    if (base === 0 && adjustments.length === 0) continue;
    const province = p.profile?.province ?? "PE";
    const resolved = await verifiedRules(tx, actor.organizationId, province, run.payDate);
    const years = p.profile?.hireDate ? differenceInCalendarYears(parseISO(run.periodEnd), parseISO(p.profile.hireDate)) : 0;
    const vacBps = p.profile?.vacationPayBps ?? ("rules" in resolved ? vacationBps(resolved.rules.provincial, years) : 0);
    const vacation = p.profile?.vacationPaidEachPeriod === false ? 0 : Math.round((base * vacBps) / 10000);
    const adjTaxable = adjustments.filter((a) => a.taxable).reduce((s, a) => s + a.amountCents, 0);
    const adjNonTaxable = adjustments.filter((a) => !a.taxable).reduce((s, a) => s + a.amountCents, 0);
    const gross = base + vacation + adjTaxable;

    const [ytd] = await tx.execute<{ gross: number; cpp: number; cpp2: number; ei: number }>(sql`
      select coalesce(sum(s.taxable_cents),0)::bigint as gross, coalesce(sum(s.cpp_cents),0)::bigint as cpp, coalesce(sum(s.cpp2_cents),0)::bigint as cpp2, coalesce(sum(s.ei_cents),0)::bigint as ei
      from pay_stubs s join pay_runs r on r.id = s.pay_run_id
      where s.organization_id = ${actor.organizationId} and s.user_id = ${p.userId} and r.status in ('approved','paid') and r.pay_date >= ${yearStart} and r.pay_date < ${run.payDate}`);
    const ytdIn = { pensionableCents: Number(ytd.gross), cppCents: Number(ytd.cpp), cpp2Cents: Number(ytd.cpp2), insurableCents: Number(ytd.gross), eiCents: Number(ytd.ei) };

    let d = { cppCents: 0, cpp2Cents: 0, eiCents: 0, federalTaxCents: 0, provincialTaxCents: 0, employerCppCents: 0, employerCpp2Cents: 0, employerEiCents: 0, netCents: gross, trace: {} as Record<string, number> };
    let missing: string[] = [];
    if ("rules" in resolved) {
      d = calculateDeductions(
        { periodsPerYear: run.periodsPerYear, grossCents: gross, ytd: ytdIn, td1FederalCents: p.profile?.td1FederalClaimCents ?? null, td1ProvincialCents: p.profile?.td1ProvincialClaimCents ?? null, cppExempt: p.profile?.cppExempt, eiExempt: p.profile?.eiExempt, additionalTaxCents: p.profile?.additionalTaxCents ?? 0 },
        resolved.rules,
      );
      resolved.keys.forEach((k) => ruleKeys.add(k));
    } else missing = resolved.missing;

    const [stub] = await tx
      .insert(payStubs)
      .values({
        organizationId: actor.organizationId,
        payRunId: runId,
        userId: p.userId,
        province,
        grossCents: gross + adjNonTaxable,
        vacationPayCents: vacation,
        taxableCents: gross,
        cppCents: d.cppCents,
        cpp2Cents: d.cpp2Cents,
        eiCents: d.eiCents,
        federalTaxCents: d.federalTaxCents,
        provincialTaxCents: d.provincialTaxCents,
        netCents: d.netCents + adjNonTaxable,
        employerCppCents: d.employerCppCents,
        employerCpp2Cents: d.employerCpp2Cents,
        employerEiCents: d.employerEiCents,
        hours: Math.round((earn.minutes / 60) * 100) / 100,
        jobsCompleted: earn.jobsCompleted,
        calculation: { trace: d.trace, ytd: ytdIn, vacationBps: vacBps, yearsOfService: years, missingRules: missing, problems: earn.problems, ruleSets: "keys" in resolved ? resolved.keys : [] },
      })
      .returning({ id: payStubs.id });
    const allLines = [
      ...earn.lines,
      ...(vacation ? [{ kind: "vacation", description: `Vacation pay ${(vacBps / 100).toFixed(2)}%`, quantity: null, rate: vacBps, amountCents: vacation }] : []),
      ...adjustments.map((a) => ({ kind: "adjustment", description: a.description + (a.taxable ? "" : " (non-taxable)"), quantity: null, rate: null, amountCents: a.amountCents })),
    ];
    if (allLines.length) await tx.insert(payStubLines).values(allLines.map((l) => ({ organizationId: actor.organizationId, payStubId: stub.id, ...l })));
  }
  await tx.update(payRuns).set({ ruleSets: [...ruleKeys] }).where(eq(payRuns.id, runId));
}

export const addAdjustment = defineCommand({
  name: "payroll.addAdjustment",
  permission: "payroll.run",
  input: z.object({ payRunId: z.uuid(), userId: z.uuid(), description: z.string().trim().min(2).max(200), amount: z.union([z.string(), z.number()]), taxable: z.boolean().default(true) }),
  run: async (ctx, input) => {
    const [run] = await ctx.tx.select().from(payRuns).where(and(eq(payRuns.id, input.payRunId), eq(payRuns.organizationId, ctx.actor.organizationId)));
    if (!run) throw notFound("Pay run");
    if (run.status !== "draft") throw precondition("Add adjustments to a draft pay run.");
    const cents = Math.round(Number(String(input.amount).replace(/[$,\s]/g, "")) * 100);
    if (!Number.isFinite(cents) || cents === 0) throw invalid("Enter an amount");
    await ctx.tx.insert(payAdjustments).values({ organizationId: ctx.actor.organizationId, userId: input.userId, payRunId: run.id, description: input.description, amountCents: cents, taxable: input.taxable, createdBy: ctx.actor.userId });
    await recalculatePayRun.inTx(ctx, { id: run.id });
  },
});

/** Approving freezes the stubs, locks the time entries used, and books wages and source deductions. */
export const approvePayRun = defineCommand({
  name: "payroll.approve",
  permission: "payroll.approve",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [run] = await tx.select().from(payRuns).where(and(eq(payRuns.id, input.id), eq(payRuns.organizationId, actor.organizationId)));
    if (!run) throw notFound("Pay run");
    if (run.status !== "draft") throw precondition("This pay run was already approved.");
    const stubs = await tx.select().from(payStubs).where(eq(payStubs.payRunId, run.id));
    if (!stubs.length) throw precondition("There's nothing to pay in this period.");
    const blocked = stubs.filter((s) => ((s.calculation as { missingRules?: string[] }).missingRules ?? []).length || ((s.calculation as { problems?: string[] }).problems ?? []).length);
    if (blocked.length) throw precondition("Some pay stubs can't be finalized: verified CRA rates are missing, or someone is still clocked in / has no rate. Fix them and recalculate.");
    await tx.update(payRuns).set({ status: "approved", approvedAt: new Date(), approvedBy: actor.userId }).where(eq(payRuns.id, run.id));
    const entryIds = (await tx.select({ id: payStubLines.timeEntryId }).from(payStubLines).where(and(inArray(payStubLines.payStubId, stubs.map((s) => s.id)), sql`${payStubLines.timeEntryId} is not null`))).map((x) => x.id!);
    if (entryIds.length) await tx.update(timeEntries).set({ lockedByPayRunId: run.id }).where(inArray(timeEntries.id, entryIds));
    const sum = (k: keyof (typeof stubs)[number]) => stubs.reduce((s, x) => s + Number(x[k]), 0);
    const gross = sum("grossCents");
    const employer = sum("employerCppCents") + sum("employerCpp2Cents") + sum("employerEiCents");
    const employeeDeductions = sum("cppCents") + sum("cpp2Cents") + sum("eiCents") + sum("federalTaxCents") + sum("provincialTaxCents");
    const net = sum("netCents");
    await post(tx, actor.organizationId, {
      date: run.payDate,
      memo: `Payroll ${run.periodStart} – ${run.periodEnd}`,
      sourceType: "payroll",
      sourceId: run.id,
      sourceEvent: "approved",
      createdBy: actor.userId,
      lines: [
        { account: "wages", debit: gross },
        { account: "payroll_employer", debit: employer },
        { account: "payroll_liabilities", credit: employeeDeductions + employer },
        { account: "ap", credit: net },
      ],
    });
    await emit({ type: "payroll.approved", entityType: "pay_run", entityId: run.id, payload: { grossCents: gross, netCents: net } });
  },
});

export const markStubPaid = defineCommand({
  name: "payroll.markPaid",
  permission: "payroll.pay",
  input: z.object({ stubId: z.uuid(), method: z.enum(["etransfer", "cheque", "cash", "direct_deposit", "other"]), reference: optText(120), paidOn: z.iso.date() }),
  run: async ({ tx, actor, emit }, input) => {
    const [s] = await tx.select({ stub: payStubs, run: payRuns }).from(payStubs).innerJoin(payRuns, eq(payRuns.id, payStubs.payRunId)).where(and(eq(payStubs.id, input.stubId), eq(payStubs.organizationId, actor.organizationId)));
    if (!s) throw notFound("Pay stub");
    if (s.run.status === "draft") throw precondition("Approve the pay run before recording payments.");
    if (s.stub.paidAt) return;
    await tx.update(payStubs).set({ paidAt: new Date(`${input.paidOn}T12:00:00Z`), paymentMethod: input.method, paymentReference: input.reference, paidBy: actor.userId }).where(eq(payStubs.id, s.stub.id));
    await post(tx, actor.organizationId, {
      date: input.paidOn,
      memo: `Net pay · ${input.method}${input.reference ? ` ${input.reference}` : ""}`,
      sourceType: "pay_stub",
      sourceId: s.stub.id,
      sourceEvent: "paid",
      createdBy: actor.userId,
      lines: [
        { account: "ap", debit: s.stub.netCents },
        { account: input.method === "cash" ? "cash" : "bank", credit: s.stub.netCents },
      ],
    });
    const [{ unpaid }] = await tx.select({ unpaid: sql<number>`count(*)::int` }).from(payStubs).where(and(eq(payStubs.payRunId, s.run.id), isNull(payStubs.paidAt)));
    if (unpaid === 0) await tx.update(payRuns).set({ status: "paid" }).where(eq(payRuns.id, s.run.id));
    await emit({ type: "payroll.stub_paid", entityType: "pay_stub", entityId: s.stub.id, payload: { userId: s.stub.userId, netCents: s.stub.netCents } });
  },
});

// ---------- Remittances & year-end ----------

/** Source deductions owed per month (by pay date): employee CPP, CPP2, EI and income tax plus the employer's CPP, CPP2 and EI. */
export async function remittanceSummary(actor: Actor, year: number) {
  return query(actor, "payroll.view", async (tx) => {
    const rows = await tx.execute<{ period: string; owed: number; employee: number; employer: number }>(sql`
      select to_char(r.pay_date, 'YYYY-MM') as period,
        sum(s.cpp_cents + s.cpp2_cents + s.ei_cents + s.federal_tax_cents + s.provincial_tax_cents + s.employer_cpp_cents + s.employer_cpp2_cents + s.employer_ei_cents)::bigint as owed,
        sum(s.cpp_cents + s.cpp2_cents + s.ei_cents + s.federal_tax_cents + s.provincial_tax_cents)::bigint as employee,
        sum(s.employer_cpp_cents + s.employer_cpp2_cents + s.employer_ei_cents)::bigint as employer
      from pay_stubs s join pay_runs r on r.id = s.pay_run_id
      where s.organization_id = ${actor.organizationId} and r.status in ('approved','paid') and extract(year from r.pay_date) = ${year}
      group by 1 order by 1`);
    const recorded = await tx.select().from(remittances).where(and(eq(remittances.organizationId, actor.organizationId), sql`${remittances.period} like ${year + "-%"}`));
    return rows.map((r) => {
      const rec = recorded.find((x) => x.period === r.period);
      return {
        period: r.period,
        owedCents: Number(r.owed),
        employeeCents: Number(r.employee),
        employerCents: Number(r.employer),
        // regular remitters: due the 15th of the following month
        dueDate: format(addMonths(parseISO(`${r.period}-15`), 1), "yyyy-MM-dd"),
        remittedOn: rec?.remittedOn ?? null,
        reference: rec?.reference ?? null,
      };
    });
  });
}

export const recordRemittance = defineCommand({
  name: "payroll.recordRemittance",
  permission: "payroll.pay",
  input: z.object({ period: z.string().regex(/^\d{4}-\d{2}$/), amountCents: z.number().int().positive(), remittedOn: z.iso.date(), reference: optText(120) }),
  run: async ({ tx, actor, emit }, input) => {
    const [r] = await tx
      .insert(remittances)
      .values({ organizationId: actor.organizationId, period: input.period, amountDueCents: input.amountCents, dueDate: format(addMonths(parseISO(`${input.period}-15`), 1), "yyyy-MM-dd"), remittedOn: input.remittedOn, reference: input.reference, recordedBy: actor.userId })
      .onConflictDoNothing()
      .returning({ id: remittances.id });
    if (!r) throw precondition("This month's remittance is already recorded.");
    await post(tx, actor.organizationId, {
      date: input.remittedOn,
      memo: `CRA payroll remittance ${input.period}`,
      sourceType: "remittance",
      sourceId: r.id,
      sourceEvent: "paid",
      createdBy: actor.userId,
      lines: [
        { account: "payroll_liabilities", debit: input.amountCents },
        { account: "bank", credit: input.amountCents },
      ],
    });
    await emit({ type: "payroll.remitted", entityType: "remittance", entityId: r.id, payload: { period: input.period } });
  },
});

/** Year-end totals per employee, in the shape of T4 slip boxes. */
export async function t4Summary(actor: Actor, year: number) {
  return query(actor, "payroll.view", async (tx) => {
    const rows = await tx.execute<{ user_id: string; name: string; province: string; sin_last3: string | null; b14: number; b16: number; b16a: number; b18: number; b22: number }>(sql`
      select s.user_id, u.name, max(s.province) as province, max(p.sin_last3) as sin_last3,
        sum(s.taxable_cents)::bigint as b14, sum(s.cpp_cents)::bigint as b16, sum(s.cpp2_cents)::bigint as b16a, sum(s.ei_cents)::bigint as b18,
        sum(s.federal_tax_cents + s.provincial_tax_cents)::bigint as b22
      from pay_stubs s join pay_runs r on r.id = s.pay_run_id join "user" u on u.id = s.user_id
      left join employee_profiles p on p.user_id = s.user_id and p.organization_id = s.organization_id
      where s.organization_id = ${actor.organizationId} and r.status in ('approved','paid') and extract(year from r.pay_date) = ${year}
      group by s.user_id, u.name order by u.name`);
    return rows.map((r) => ({ userId: r.user_id, name: r.name, province: r.province, sinLast3: r.sin_last3, box14: Number(r.b14), box16: Number(r.b16), box16A: Number(r.b16a), box18: Number(r.b18), box22: Number(r.b22), box24: Number(r.b14), box26: Number(r.b14) }));
  });
}

// ---------- Queries ----------

export async function listPayRuns(actor: Actor) {
  return query(actor, "payroll.view", (tx) =>
    tx
      .select({
        run: payRuns,
        people: sql<number>`(select count(*)::int from pay_stubs s where s.pay_run_id = ${q(payRuns.id)})`,
        gross: sql<number>`(select coalesce(sum(gross_cents),0)::bigint from pay_stubs s where s.pay_run_id = ${q(payRuns.id)})`,
        net: sql<number>`(select coalesce(sum(net_cents),0)::bigint from pay_stubs s where s.pay_run_id = ${q(payRuns.id)})`,
        unpaid: sql<number>`(select coalesce(sum(net_cents),0)::bigint from pay_stubs s where s.pay_run_id = ${q(payRuns.id)} and s.paid_at is null)`,
      })
      .from(payRuns)
      .where(eq(payRuns.organizationId, actor.organizationId))
      .orderBy(desc(payRuns.periodStart)),
  );
}

export async function getPayRun(actor: Actor, id: string) {
  return query(actor, "payroll.view", async (tx) => {
    const [run] = await tx.select().from(payRuns).where(and(eq(payRuns.id, id), eq(payRuns.organizationId, actor.organizationId)));
    if (!run) throw notFound("Pay run");
    const stubs = await tx.select({ stub: payStubs, name: user.name }).from(payStubs).innerJoin(user, eq(user.id, payStubs.userId)).where(eq(payStubs.payRunId, id)).orderBy(asc(user.name));
    const lines = stubs.length ? await tx.select().from(payStubLines).where(inArray(payStubLines.payStubId, stubs.map((s) => s.stub.id))) : [];
    return { run, stubs: stubs.map((s) => ({ ...s, lines: lines.filter((l) => l.payStubId === s.stub.id) })) };
  });
}

/** A person's own pay stubs (or anyone's, for payroll managers). */
export async function myPayStubs(actor: Actor, userId?: string) {
  const target = userId ?? actor.userId!;
  if (target !== actor.userId) assertCan(actor, "payroll.view");
  else assertCan(actor, ["payroll.view_own", "payroll.view"]);
  return query(actor, null, async (tx) => {
    const stubs = await tx
      .select({ stub: payStubs, run: payRuns })
      .from(payStubs)
      .innerJoin(payRuns, eq(payRuns.id, payStubs.payRunId))
      .where(and(eq(payStubs.organizationId, actor.organizationId), eq(payStubs.userId, target), inArray(payRuns.status, ["approved", "paid"])))
      .orderBy(desc(payRuns.payDate));
    const lines = stubs.length ? await tx.select().from(payStubLines).where(inArray(payStubLines.payStubId, stubs.map((s) => s.stub.id))) : [];
    return stubs.map((s) => ({ ...s, lines: lines.filter((l) => l.payStubId === s.stub.id) }));
  });
}

/** Net pay approved but not yet paid — the dashboard's "outstanding crew payroll". */
export async function outstandingPayroll(actor: Actor) {
  if (!can(actor, "payroll.view")) return null;
  return query(actor, null, async (tx) => {
    const [r] = await tx
      .select({ n: sql<number>`count(*)::int`, total: sql<number>`coalesce(sum(${payStubs.netCents}),0)::bigint` })
      .from(payStubs)
      .innerJoin(payRuns, eq(payRuns.id, payStubs.payRunId))
      .where(and(eq(payStubs.organizationId, actor.organizationId), eq(payRuns.status, "approved"), isNull(payStubs.paidAt)));
    return { count: r.n, totalCents: Number(r.total) };
  });
}

// ---------- My pay per job ----------

export type MyJobPay = { cents: number; parts: string[] };

/**
 * What the signed-in person earns on each of the given jobs, from their own pay rates: a flat amount per job, a percent
 * of the job (split across the crew), and commission on jobs they sold. Hourly pay isn't per job, so it isn't shown here.
 * Only the person's own numbers: needs "View own pay stubs".
 */
export async function myPayForJobs(actor: Actor, jobIds: string[]): Promise<{ byJob: Record<string, MyJobPay>; hourlyOnly: boolean }> {
  if (!actor.userId || jobIds.length === 0 || !can(actor, "payroll.view_own")) return { byJob: {}, hourlyOnly: false };
  const me = actor.userId;
  return query(actor, null, async (tx) => {
    const rates = await tx.select().from(payRates).where(and(eq(payRates.organizationId, actor.organizationId), eq(payRates.userId, me)));
    if (rates.length === 0) return { byJob: {}, hourlyOnly: false };
    const rows = await tx
      .select({
        id: jobs.id,
        startsAt: jobs.startsAt,
        completedAt: jobs.completedAt,
        subtotalCents: jobs.subtotalCents,
        discountCents: jobs.discountCents,
        salespersonId: jobs.salespersonId,
        mine: sql<boolean>`exists (select 1 from job_assignments x where x.job_id = ${q(jobs.id)} and x.active and x.user_id = ${me})`,
        crewSize: sql<number>`(select count(*)::int from job_assignments x where x.job_id = ${q(jobs.id)} and x.active)`,
      })
      .from(jobs)
      .where(and(eq(jobs.organizationId, actor.organizationId), inArray(jobs.id, jobIds)));
    const byJob: Record<string, MyJobPay> = {};
    const pctLabel = (bps: number) => (bps / 100).toFixed(bps % 100 ? 2 : 0);
    for (const j of rows) {
      const when = j.completedAt ?? j.startsAt ?? new Date();
      const d = format(new TZDate(when.getTime(), actor.timezone), "yyyy-MM-dd");
      const net = j.subtotalCents - j.discountCents;
      let cents = 0;
      const parts: string[] = [];
      if (j.mine) {
        const flat = rateOn(rates, "per_job", d);
        if (flat) {
          cents += flat.amount;
          parts.push("flat rate per job");
        }
        const pct = rateOn(rates, "job_percent", d);
        if (pct) {
          const crew = Math.max(1, Number(j.crewSize));
          cents += Math.round(((net / crew) * pct.amount) / 10000);
          parts.push(`${pctLabel(pct.amount)}% of the job${crew > 1 ? `, split ${crew} ways` : ""}`);
        }
      }
      if (j.salespersonId === me) {
        const com = rateOn(rates, "commission_percent", d);
        if (com) {
          cents += Math.round((net * com.amount) / 10000);
          parts.push(`${pctLabel(com.amount)}% commission`);
        }
      }
      if (parts.length) byJob[j.id] = { cents, parts };
    }
    return { byJob, hourlyOnly: rates.every((r) => r.kind === "hourly") };
  });
}

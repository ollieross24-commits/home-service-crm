import "server-only";
import { q } from "@/server/db/qualified";
import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, addWeeks, addYears, startOfMonth, startOfWeek, startOfYear } from "date-fns";
import { and, asc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { customers, estimates, jobs, leads, memberships, roles, servicePlans, tasks, organizations, user } from "@/server/db/schema";
import { visitsPerYear, type Frequency, type Unit } from "@/lib/plan-schedule";
import { FORECAST_MIN_MONTHS, forecastRevenue, monthPace, resolveChanges, type BusinessFacts, type Forecast } from "@/lib/forecast";
import { closedIn, notPlanned, seasonFactors, type StoredOutlook } from "@/lib/ai-outlook";
import { MIX_PRESETS, mixVisits, normalizeMix } from "@/lib/goal-plan";
import { query } from "../_core/command";
import { can, type Actor } from "../_core/actor";

export type Period = "day" | "week" | "month" | "year";

/** [start, end) of the current period and the previous one, in the org's time zone. */
export function periodRange(period: Period, tz: string, now = new Date()) {
  const z = new TZDate(now.getTime(), tz);
  let start: TZDate;
  let next: (d: TZDate) => TZDate;
  let prev: (d: TZDate) => TZDate;
  switch (period) {
    case "day":
      start = new TZDate(z.getFullYear(), z.getMonth(), z.getDate(), tz);
      next = (d) => addDays(d, 1);
      prev = (d) => addDays(d, -1);
      break;
    case "week":
      start = startOfWeek(z, { weekStartsOn: 0 });
      start.setHours(0, 0, 0, 0);
      next = (d) => addWeeks(d, 1);
      prev = (d) => addWeeks(d, -1);
      break;
    case "month":
      start = startOfMonth(z);
      start.setHours(0, 0, 0, 0);
      next = (d) => addMonths(d, 1);
      prev = (d) => addMonths(d, -1);
      break;
    case "year":
      start = startOfYear(z);
      start.setHours(0, 0, 0, 0);
      next = (d) => addYears(d, 1);
      prev = (d) => addYears(d, -1);
      break;
  }
  const end = next(start);
  const prevStart = prev(start);
  return { start: new Date(start.getTime()), end: new Date(end.getTime()), prevStart: new Date(prevStart.getTime()) };
}

/**
 * Completed revenue (canonical definition, docs/PRODUCT_SPEC.md §7):
 * sum of (subtotal − discount) for jobs with status `completed` and completed_at in range. Tax and tips excluded.
 */
const completedRevenue = sql<number>`coalesce(sum(${jobs.subtotalCents} - ${jobs.discountCents}), 0)::bigint`;

export async function dashboardData(actor: Actor, period: Period) {
  const tz = actor.timezone;
  const { start, end, prevStart } = periodRange(period, tz);
  const today = periodRange("day", tz);
  const showMoney = can(actor, "dashboard.financials");
  return query(actor, "dashboard.view", async (tx) => {
    const org = actor.organizationId;
    const notDeleted = isNull(jobs.deletedAt);

    const [cur] = await tx
      .select({ revenue: completedRevenue, count: sql<number>`count(*)::int` })
      .from(jobs)
      .where(and(eq(jobs.organizationId, org), notDeleted, eq(jobs.status, "completed"), gte(jobs.completedAt, start), lt(jobs.completedAt, end)));
    const [prev] = await tx
      .select({ revenue: completedRevenue, count: sql<number>`count(*)::int` })
      .from(jobs)
      .where(and(eq(jobs.organizationId, org), notDeleted, eq(jobs.status, "completed"), gte(jobs.completedAt, prevStart), lt(jobs.completedAt, start)));

    const [booked] = await tx
      .select({ value: sql<number>`coalesce(sum(${jobs.subtotalCents} - ${jobs.discountCents}),0)::bigint`, count: sql<number>`count(*)::int` })
      .from(jobs)
      .where(and(eq(jobs.organizationId, org), notDeleted, inArray(jobs.status, ["scheduled", "rescheduled", "en_route", "started"]), gte(jobs.startsAt, start), lt(jobs.startsAt, end)));

    const [newLeads] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(leads)
      .where(and(eq(leads.organizationId, org), isNull(leads.deletedAt), gte(leads.createdAt, start), lt(leads.createdAt, end)));
    const [openEst] = await tx
      .select({ n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(total_cents),0)::bigint` })
      .from(estimates)
      .where(and(eq(estimates.organizationId, org), isNull(estimates.deletedAt), inArray(estimates.status, ["sent", "viewed"])));
    const [wonEst] = await tx
      .select({ n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(subtotal_cents - discount_cents),0)::bigint` })
      .from(estimates)
      .where(and(eq(estimates.organizationId, org), isNull(estimates.deletedAt), gte(estimates.acceptedAt, start), lt(estimates.acceptedAt, end)));

    const todayJobs = await tx
      .select({
        id: jobs.id,
        number: jobs.number,
        title: jobs.title,
        status: jobs.status,
        startsAt: jobs.startsAt,
        endsAt: jobs.endsAt,
        customerName: customers.displayName,
        totalCents: jobs.totalCents,
        address: sql<string | null>`(select concat_ws(', ', a.line1, a.city) from addresses a where a.id = ${q(jobs.addressId)})`,
        assignees: sql<{ id: string; name: string }[]>`coalesce((select json_agg(json_build_object('id', u.id, 'name', u.name)) from job_assignments ja join "user" u on u.id = ja.user_id where ja.job_id = ${q(jobs.id)} and ja.active), '[]'::json)`,
      })
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .where(and(eq(jobs.organizationId, org), notDeleted, sql`${jobs.status} <> 'cancelled'`, gte(jobs.startsAt, today.start), lt(jobs.startsAt, today.end)))
      .orderBy(asc(jobs.startsAt));

    // next 7 days, grouped by local day
    const weekEnd = new Date(today.start.getTime() + 7 * 86400_000);
    const upcoming = await tx
      .select({ startsAt: jobs.startsAt, total: jobs.totalCents })
      .from(jobs)
      .where(and(eq(jobs.organizationId, org), notDeleted, inArray(jobs.status, ["scheduled", "rescheduled", "en_route", "started", "completed"]), gte(jobs.startsAt, today.start), lt(jobs.startsAt, weekEnd)));

    // Needs attention
    const [unscheduled] = await tx.select({ n: sql<number>`count(*)::int` }).from(jobs).where(and(eq(jobs.organizationId, org), notDeleted, eq(jobs.status, "unscheduled")));
    const [staleEstimates] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(estimates)
      .where(and(eq(estimates.organizationId, org), isNull(estimates.deletedAt), inArray(estimates.status, ["sent", "viewed"]), lt(estimates.sentAt, new Date(Date.now() - 3 * 86400_000))));
    const [untouchedLeads] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(leads)
      .where(and(eq(leads.organizationId, org), isNull(leads.deletedAt), isNull(leads.customerId), isNull(leads.lastContactedAt), lt(leads.createdAt, new Date(Date.now() - 2 * 86400_000)), sql`${leads.stageId} in (select id from lead_stages where kind = 'open')`));
    const [overdueTasks] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(tasks)
      .where(and(eq(tasks.organizationId, org), isNull(tasks.deletedAt), isNull(tasks.completedAt), lt(tasks.dueAt, new Date())));
    const [lateJobs] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(jobs)
      .where(and(eq(jobs.organizationId, org), notDeleted, inArray(jobs.status, ["scheduled", "rescheduled"]), lt(jobs.endsAt, new Date())));

    const myTasks = await tx
      .select()
      .from(tasks)
      .where(and(eq(tasks.organizationId, org), eq(tasks.assigneeId, actor.userId!), isNull(tasks.completedAt), isNull(tasks.deletedAt)))
      .orderBy(sql`${tasks.dueAt} asc nulls last`)
      .limit(8);

    // Crew today: each active member's booked minutes today
    const crewToday = await tx
      .select({
        userId: memberships.userId,
        name: user.name,
        color: memberships.color,
        jobs: sql<number>`(select count(*)::int from job_assignments ja join jobs j on j.id = ja.job_id where ja.user_id = ${q(memberships.userId)} and ja.active and j.deleted_at is null and j.status <> 'cancelled' and j.starts_at >= ${today.start.toISOString()} and j.starts_at < ${today.end.toISOString()})`,
        minutes: sql<number>`coalesce((select sum(extract(epoch from (j.ends_at - j.starts_at)) / 60)::int from job_assignments ja join jobs j on j.id = ja.job_id where ja.user_id = ${memberships.userId} and ja.active and j.deleted_at is null and j.status <> 'cancelled' and j.starts_at >= ${today.start.toISOString()} and j.starts_at < ${today.end.toISOString()}), 0)`,
      })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.organizationId, org), eq(memberships.status, "active")))
      .orderBy(asc(user.name));

    // Leaderboard: completed revenue credited to each assigned person (split evenly), and estimates won by salesperson
    const leaderboard = await tx.execute<{ user_id: string; name: string; jobs: number; revenue: number }>(sql`
      select u.id as user_id, u.name, count(*)::int as jobs,
             coalesce(sum((j.subtotal_cents - j.discount_cents)::numeric / nullif((select count(*) from job_assignments x where x.job_id = j.id and x.active), 0)), 0)::bigint as revenue
      from jobs j
      join job_assignments ja on ja.job_id = j.id and ja.active
      join "user" u on u.id = ja.user_id
      where j.organization_id = ${org} and j.deleted_at is null and j.status = 'completed'
        and j.completed_at >= ${start.toISOString()} and j.completed_at < ${end.toISOString()}
      group by u.id, u.name order by revenue desc limit 8`);

    // Charts: daily completed revenue for last 30 days, monthly for last 12 months (local dates)
    const daily = await tx.execute<{ d: string; revenue: number }>(sql`
      select to_char(completed_at at time zone ${tz}, 'YYYY-MM-DD') as d, coalesce(sum(subtotal_cents - discount_cents),0)::bigint as revenue
      from jobs where organization_id = ${org} and deleted_at is null and status = 'completed'
        and completed_at >= ${new Date(today.start.getTime() - 29 * 86400_000).toISOString()}
      group by 1 order by 1`);
    const monthly = await tx.execute<{ m: string; revenue: number }>(sql`
      select to_char(completed_at at time zone ${tz}, 'YYYY-MM') as m, coalesce(sum(subtotal_cents - discount_cents),0)::bigint as revenue
      from jobs where organization_id = ${org} and deleted_at is null and status = 'completed'
        and completed_at >= ${new Date(addMonths(periodRange("month", tz).start, -11).getTime()).toISOString()}
      group by 1 order by 1`);

    return {
      period,
      range: { start, end },
      showMoney,
      completed: { revenueCents: Number(cur.revenue), count: cur.count, prevRevenueCents: Number(prev.revenue), prevCount: prev.count },
      booked: { valueCents: Number(booked.value), count: booked.count },
      newLeads: newLeads.n,
      openEstimates: { count: openEst.n, valueCents: Number(openEst.value) },
      wonEstimates: { count: wonEst.n, valueCents: Number(wonEst.value) },
      todayJobs,
      upcoming: upcoming.map((u) => ({ startsAt: u.startsAt!, totalCents: u.total })),
      attention: { unscheduled: unscheduled.n, staleEstimates: staleEstimates.n, untouchedLeads: untouchedLeads.n, overdueTasks: overdueTasks.n, lateJobs: lateJobs.n },
      myTasks,
      crewToday,
      leaderboard: leaderboard.map((r) => ({ userId: r.user_id, name: r.name, jobs: Number(r.jobs), revenueCents: Number(r.revenue) })),
      daily: daily.map((r) => ({ d: r.d, revenueCents: Number(r.revenue) })),
      monthly: monthly.map((r) => ({ m: r.m, revenueCents: Number(r.revenue) })),
    };
  });
}

/** `arr` is annual recurring revenue from service plans as it stood at the end of the bucket (or now). */
export type PanelBucket = { key: string; revenue: number; collected: number; expenses: number; arr: number };
export type RevenuePanel = {
  period: Period;
  offset: number;
  start: string;
  end: string;
  unit: "hour" | "day" | "month";
  buckets: PanelBucket[];
  totals: { revenue: number; collected: number; expenses: number; profit: number; arr: number; jobs: number };
  previous: { revenue: number; collected: number; expenses: number; profit: number; arr: number };
  /** Monthly goal (cents) and progress for the current month; null when no goal is set. */
  goal: { cents: number; monthRevenue: number } | null;
};

/** Shift a period back by `offset` steps (0 = current, 1 = previous, ...). */
function shiftedRange(period: Period, tz: string, offset: number) {
  let r = periodRange(period, tz);
  for (let i = 0; i < offset; i++) r = periodRange(period, tz, new Date(r.start.getTime() - 1));
  return r;
}

/**
 * Money for the dashboard's revenue panel: completed revenue (jobs finished), money collected (payments received),
 * expenses and their difference, bucketed for a chart. Needs the financials permission.
 */
export async function revenuePanel(actor: Actor, period: Period, offset = 0, goalCents?: number | null): Promise<RevenuePanel | null> {
  if (!can(actor, "dashboard.financials")) return null;
  const tz = actor.timezone;
  const off = Math.max(0, Math.min(60, Math.floor(offset)));
  const { start, end, prevStart } = shiftedRange(period, tz, off);
  const unit = period === "day" ? "hour" : period === "year" ? "month" : "day";
  const fmt = unit === "hour" ? "YYYY-MM-DD HH24" : unit === "day" ? "YYYY-MM-DD" : "YYYY-MM";
  return query(actor, "dashboard.view", async (tx) => {
    const org = actor.organizationId;
    // Raw SQL takes timestamps as ISO strings.
    const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;
    const bucket = (col: unknown) => sql<string>`to_char(date_trunc(${unit}, ${col} at time zone ${tz}), ${fmt})`;
    const rev = await tx.execute<{ k: string; v: number; n: number }>(sql`
      select ${bucket(sql`completed_at`)} as k, coalesce(sum(subtotal_cents - discount_cents),0)::bigint as v, count(*)::int as n
      from jobs where organization_id = ${org} and deleted_at is null and status = 'completed' and completed_at >= ${ts(start)} and completed_at < ${ts(end)}
      group by 1`);
    const col = await tx.execute<{ k: string; v: number }>(sql`
      select ${bucket(sql`received_at`)} as k, coalesce(sum(amount_cents),0)::bigint as v
      from payments where organization_id = ${org} and status = 'succeeded' and received_at >= ${ts(start)} and received_at < ${ts(end)}
      group by 1`);
    // Expenses have a date, not a time: they land at the start of their day.
    const startDay = sql`(${ts(start)} at time zone ${tz})::date`;
    const endDay = sql`(${ts(end)} at time zone ${tz})::date`;
    const exp = await tx.execute<{ k: string; v: number }>(sql`
      select to_char(date_trunc(${unit === "month" ? "month" : "day"}, incurred_on::timestamp), ${unit === "month" ? "YYYY-MM" : unit === "hour" ? "YYYY-MM-DD 00" : "YYYY-MM-DD"}) as k,
             coalesce(sum(amount_cents),0)::bigint as v
      from expenses where organization_id = ${org} and deleted_at is null and incurred_on >= ${startDay} and incurred_on < ${endDay}
      group by 1`);
    const [prev] = await tx.execute<{ revenue: number; collected: number; expenses: number }>(sql`
      select
        (select coalesce(sum(subtotal_cents - discount_cents),0)::bigint from jobs where organization_id = ${org} and deleted_at is null and status = 'completed' and completed_at >= ${ts(prevStart)} and completed_at < ${ts(start)}) as revenue,
        (select coalesce(sum(amount_cents),0)::bigint from payments where organization_id = ${org} and status = 'succeeded' and received_at >= ${ts(prevStart)} and received_at < ${ts(start)}) as collected,
        (select coalesce(sum(amount_cents),0)::bigint from expenses where organization_id = ${org} and deleted_at is null and incurred_on >= (${ts(prevStart)} at time zone ${tz})::date and incurred_on < ${startDay}) as expenses`);

    // Every bucket in the range, so the chart has no gaps.
    const keys: string[] = [];
    const ends: Date[] = [];
    const z = new TZDate(start.getTime(), tz);
    const endMs = end.getTime();
    for (let d = z; d.getTime() < endMs; ) {
      const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0"), h = String(d.getHours()).padStart(2, "0");
      keys.push(unit === "hour" ? `${y}-${m}-${dd} ${h}` : unit === "day" ? `${y}-${m}-${dd}` : `${y}-${m}`);
      d = unit === "hour" ? new TZDate(d.getTime() + 3600_000, tz) : unit === "day" ? addDays(d, 1) : addMonths(d, 1);
      ends.push(new Date(d.getTime()));
    }
    const arrAt = await planArr(tx, org, tz);
    const rows = <T extends { k: string; v: number }>(r: readonly T[]) => [...r];
    const map = (r: { k: string; v: number }[]) => new Map(r.map((x) => [x.k, Number(x.v)]));
    const R = map(rows(rev)), C = map(rows(col)), E = map(rows(exp));
    const buckets = keys.map((k, i) => ({ key: k, revenue: R.get(k) ?? 0, collected: C.get(k) ?? 0, expenses: E.get(k) ?? 0, arr: arrAt(ends[i]) }));
    const sum = (f: (b: PanelBucket) => number) => buckets.reduce((a, b) => a + f(b), 0);
    const totals = { revenue: sum((b) => b.revenue), collected: sum((b) => b.collected), expenses: sum((b) => b.expenses), profit: 0, arr: arrAt(end), jobs: rows(rev).reduce((a, r) => a + Number(r.n), 0) };
    totals.profit = totals.revenue - totals.expenses;
    const p = { revenue: Number(prev?.revenue ?? 0), collected: Number(prev?.collected ?? 0), expenses: Number(prev?.expenses ?? 0), profit: 0, arr: arrAt(start) };
    p.profit = p.revenue - p.expenses;

    let goal: RevenuePanel["goal"] = null;
    if (goalCents && goalCents > 0) {
      const m = periodRange("month", tz);
      const [g] = rows(
        await tx.execute<{ v: number; k: string }>(sql`select 'm' as k, coalesce(sum(subtotal_cents - discount_cents),0)::bigint as v from jobs where organization_id = ${org} and deleted_at is null and status = 'completed' and completed_at >= ${ts(m.start)} and completed_at < ${ts(m.end)}`),
      );
      goal = { cents: goalCents, monthRevenue: Number(g?.v ?? 0) };
    }
    return { period, offset: off, start: start.toISOString(), end: end.toISOString(), unit, buckets, totals, previous: p, goal };
  });
}

type Tx = Parameters<Parameters<typeof query>[2]>[0];

/**
 * Annual recurring revenue from service plans at any moment: the yearly value (pre-tax price per visit × visits a
 * year) of every plan that was signed and running then. Moments in the future count as now.
 */
async function planArr(tx: Tx, org: string, tz: string) {
  const plans = await tx
    .select({
      perVisit: servicePlans.perVisitSubtotalCents,
      frequency: servicePlans.frequency,
      customEvery: servicePlans.customEvery,
      customUnit: servicePlans.customUnit,
      activatedAt: servicePlans.activatedAt,
      cancelledAt: servicePlans.cancelledAt,
      startDate: servicePlans.startDate,
      endDate: servicePlans.endDate,
    })
    .from(servicePlans)
    .where(and(eq(servicePlans.organizationId, org), isNull(servicePlans.deletedAt)));
  const annual = plans.map((p) => ({ ...p, annual: p.perVisit * visitsPerYear(p.frequency as Frequency, p.customEvery, p.customUnit as Unit | null) }));
  return (when: Date) => {
    const at = new Date(Math.min(when.getTime() - 1, Date.now()));
    const day = new TZDate(at.getTime(), tz);
    const d = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    return Math.round(
      annual
        .filter((p) => p.activatedAt && p.activatedAt <= at && p.startDate <= d && p.endDate > d && (!p.cancelledAt || p.cancelledAt > at))
        .reduce((s, p) => s + p.annual, 0),
    );
  };
}

export type RevenueForecast = Forecast & {
  /** This month against what the forecast expected for it (built only from the months before). */
  thisMonth: ReturnType<typeof monthPace> | null;
  /** Real revenue for the last twelve full months, oldest first, to draw behind the forecast. */
  past: { key: string; cents: number }[];
  /** Whether jobs are finishing at all yet, for the locked message. */
  firstSale: string | null;
  /** Worked out from what the owner said a normal month is, because there isn't enough history yet. */
  fromWords?: boolean;
};

/**
 * The one-year revenue forecast for the dashboard. Uses completed revenue by month in the org's time zone. `told` adds
 * what the owner told the AI about their year; the arithmetic is the same either way.
 */
export async function revenueForecast(actor: Actor, told?: StoredOutlook): Promise<RevenueForecast | null> {
  if (!can(actor, "dashboard.financials")) return null;
  const tz = actor.timezone;
  const month = periodRange("month", tz);
  return query(actor, "dashboard.view", async (tx) => {
    const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;
    const rows = await tx.execute<{ k: string; v: number }>(sql`
      select to_char(date_trunc('month', completed_at at time zone ${tz}), 'YYYY-MM') as k, coalesce(sum(subtotal_cents - discount_cents),0)::bigint as v
      from jobs where organization_id = ${actor.organizationId} and deleted_at is null and status = 'completed' and completed_at < ${ts(month.end)}
        and completed_at >= ${ts(addMonths(new TZDate(month.start.getTime(), tz), -36))}
      group by 1 order by 1`);
    const byKey = new Map([...rows].map((r) => [r.k, Number(r.v)]));
    const cur = new TZDate(month.start.getTime(), tz);
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const thisKey = key(cur);
    // Full months only: from the first sale (at most three years back) up to last month.
    const firstKey = [...byKey.keys()].find((k) => byKey.get(k)! > 0) ?? null;
    const history: { key: string; cents: number }[] = [];
    if (firstKey && firstKey < thisKey) {
      for (let d = new TZDate(Number(firstKey.slice(0, 4)), Number(firstKey.slice(5, 7)) - 1, 1, tz); key(d) < thisKey; d = addMonths(d, 1)) {
        history.push({ key: key(d), cents: byKey.get(key(d)) ?? 0 });
      }
    }
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const plan = org?.settings.forecastPlan ?? {};
    const facts = await factsIn(tx, actor.organizationId, tz, org?.settings.goalPlan ?? {});
    const heard = told ? notPlanned(told.changes, plan.changes ?? []) : [];
    const seasons = told ? seasonFactors(told.paces) : undefined;
    // Too few months to go on: start from the normal month the owner described, as if the last three had been that.
    const enough = history.filter((h) => h.cents > 0).length >= FORECAST_MIN_MONTHS;
    const start = !enough && told?.start ? told.start : null;
    if (start) {
      // Their own average job also prices the hires they plan.
      facts.avgJobCents = start.avgCents;
      facts.monthlyCents = start.jobs * start.avgCents;
    }
    const basis = start
      ? [3, 2, 1].map((n) => {
          const d = addMonths(cur, -n);
          return { key: key(d), cents: Math.round(start.jobs * start.avgCents * (seasons?.[d.getMonth()] ?? 1)) };
        })
      : history;
    const f = forecastRevenue(basis, 12, {
      closedMonths: [...(plan.closedMonths ?? []), ...(told ? closedIn(told.paces) : [])],
      changes: resolveChanges([...(plan.changes ?? []), ...heard], facts),
      seasons,
      minSpread: start ? 0.25 : undefined,
      planGrowth: facts.plansPerMonth > 0 && facts.avgPlanMonthlyCents > 0 ? { perMonth: facts.plansPerMonth, monthlyCents: facts.avgPlanMonthlyCents } : null,
    });
    if (start && f.status === "ready") {
      // Nothing here happened yet, so there's no year to compare with and no level it has already passed.
      f.lastYear = 0;
      f.barriers = [];
    }
    const elapsed = (Date.now() - month.start.getTime()) / (month.end.getTime() - month.start.getTime());
    const thisMonth = f.status === "ready" && !start ? monthPace(f.months[0].expected, byKey.get(thisKey) ?? 0, elapsed) : null;
    return { ...f, thisMonth, past: history.slice(-12), firstSale: firstKey, ...(start ? { fromWords: true } : {}) };
  });
}

// ---------- Goal planner facts ----------

type GoalSettings = NonNullable<import("@/server/db/schema").OrgSettings["goalPlan"]>;

export type GrowthFacts = BusinessFacts & {
  /** From the business's history, before the owner's own numbers are applied. */
  history: { avgJobCents: number | null; winRate: number | null; quotes: number; plansPerMonth: number; planWinRate: number | null; planPriceCents: number | null };
  jobsPerTechDay: number;
  planMonthlyCents: number;
  /** Yearly value of the plans running now, the visits they bring a year, and how many there are of each cadence. */
  planArrCents: number;
  planVisitsPerYear: number;
  planCounts: { quarterly: number; triannual: number; biannual: number; other: number };
  /** What one new service plan brings in each month, from the mix of plans new customers choose and the average job. */
  avgPlanMonthlyCents: number;
  /** Share of new customers who take a service plan: everything in the mix except one-time. */
  planWinRate: number;
  /** What new customers choose, as shares that add to 1. */
  mix: { quarterly: number; triannual: number; biannual: number; oneTime: number };
  /** Share of plan customers who renew each year. */
  retention: number;
  /** New plans a month at that win rate and the current pace of jobs. */
  plansPerMonth: number;
  techs: number;
  activePlans: number;
};

/** The numbers the goal planner and the forecast's planned changes work from: the owner's own, else the history's. */
const list = <T,>(r: Iterable<T>) => [...r];

async function factsIn(tx: Tx, org: string, tz: string, g: GoalSettings): Promise<GrowthFacts> {
  const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();
  const [jobRow] = list(
    await tx.execute<{ n: number; avg: number | null; rev: number }>(sql`
      select count(*)::int as n, avg(subtotal_cents - discount_cents)::bigint as avg,
        coalesce(sum(subtotal_cents - discount_cents) filter (where completed_at >= ${ago(91)}::timestamptz), 0)::bigint as rev
      from jobs where organization_id = ${org} and deleted_at is null and status = 'completed' and completed_at >= ${ago(365)}::timestamptz and subtotal_cents > 0`),
  );
  const [est] = list(
    await tx.execute<{ won: number; decided: number }>(sql`
      select count(*) filter (where status in ('accepted','converted'))::int as won,
        count(*) filter (where status in ('accepted','converted','declined','expired'))::int as decided
      from estimates where organization_id = ${org} and deleted_at is null and sent_at >= ${ago(365)}::timestamptz`),
  );
  const [planRow] = list(
    await tx.execute<{ signed: number; jobs: number }>(sql`select
      (select count(*)::int from service_plans where organization_id = ${org} and deleted_at is null and activated_at >= ${ago(182)}::timestamptz) as signed,
      (select count(*)::int from jobs where organization_id = ${org} and deleted_at is null and status = 'completed' and completed_at >= ${ago(182)}::timestamptz) as jobs`),
  );
  const [techRow] = list(
    await tx.execute<{ n: number }>(sql`select count(*)::int as n from memberships m join roles r on r.id = m.role_id where m.organization_id = ${org} and m.status = 'active' and r.key = 'technician'`),
  );
  const arr = await planArr(tx, org, tz);
  const planMonthlyCents = Math.round(arr(new Date()) / 12);
  const activeRows = list(
    await tx.execute<{ frequency: string; custom_every: number | null; custom_unit: string | null }>(
      sql`select frequency, custom_every, custom_unit from service_plans where organization_id = ${org} and deleted_at is null and status = 'active'`,
    ),
  );
  const activePlans = activeRows.length;
  const planCounts = { quarterly: 0, triannual: 0, biannual: 0, other: 0 };
  let planVisitsPerYear = 0;
  for (const r of activeRows) {
    if (r.frequency === "quarterly") planCounts.quarterly++;
    else if (r.frequency === "three_per_year") planCounts.triannual++;
    else if (r.frequency === "twice_per_year") planCounts.biannual++;
    else planCounts.other++;
    planVisitsPerYear += visitsPerYear(r.frequency as Frequency, r.custom_every, r.custom_unit as Unit | null);
  }
  const histAvg = Number(jobRow?.n ?? 0) >= 3 && jobRow?.avg ? Number(jobRow.avg) : null;
  const histWin = Number(est?.decided ?? 0) >= 5 ? Number(est.won) / Number(est.decided) : null;
  const histPlans = Math.round((Number(planRow?.signed ?? 0) / 6) * 10) / 10;
  const histPlanWin = Number(planRow?.jobs ?? 0) >= 10 ? Math.min(1, Number(planRow.signed) / Number(planRow.jobs)) : null;
  const avgJobCents = g.avgJobCents ?? histAvg ?? 30_000;
  const histPlanPrice = activePlans > 0 ? Math.round(planMonthlyCents / activePlans) : null;
  const mix = normalizeMix(g.mix ?? MIX_PRESETS[0].mix);
  const { planShare, planVisitsPerYear: visitsPerNewCustomer } = mixVisits(mix);
  // A new plan's monthly value: the average plan visits a year in the mix, at the average job, over twelve months.
  const avgPlanMonthlyCents = planShare > 0 ? Math.round((avgJobCents * (visitsPerNewCustomer / planShare)) / 12) : 0;
  const planWinRate = planShare;
  const monthlyCents = Math.round(Number(jobRow?.rev ?? 0) / 3);
  return {
    avgJobCents,
    workDaysPerWeek: g.workDaysPerWeek ?? 5,
    winRate: g.winRate ?? 0.3,
    monthlyCents,
    jobsPerTechDay: g.jobsPerTechDay ?? 3,
    planMonthlyCents,
    planArrCents: arr(new Date()),
    planVisitsPerYear,
    planCounts,
    avgPlanMonthlyCents,
    planWinRate,
    mix,
    retention: g.retention ?? 0.85,
    plansPerMonth: Math.round((monthlyCents / Math.max(100, avgJobCents)) * planWinRate * 10) / 10,
    techs: Math.max(1, Number(techRow?.n ?? 0)),
    activePlans,
    history: { avgJobCents: histAvg, winRate: histWin, quotes: Number(est?.decided ?? 0), plansPerMonth: histPlans, planWinRate: histPlanWin, planPriceCents: histPlanPrice },
  };
}

export async function growthFacts(actor: Actor) {
  return query(actor, "settings.view", async (tx) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    return factsIn(tx, actor.organizationId, actor.timezone, org?.settings.goalPlan ?? {});
  });
}

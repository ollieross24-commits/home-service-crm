import "server-only";
import { q } from "@/server/db/qualified";
import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, addWeeks, addYears, startOfMonth, startOfWeek, startOfYear } from "date-fns";
import { and, asc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { customers, estimates, jobs, leads, memberships, tasks, user } from "@/server/db/schema";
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

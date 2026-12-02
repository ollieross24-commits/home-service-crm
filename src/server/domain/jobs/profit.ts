import "server-only";
import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { q } from "@/server/db/qualified";
import {
  addresses,
  expenses,
  jobAssignments,
  jobStatusHistory,
  jobs,
  payRates,
  user,
} from "@/server/db/schema";
import { query } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { notFound } from "../_core/errors";
import { rateOn } from "../people";

type Rate = typeof payRates.$inferSelect;
/** "hourly" is pay for time; everything else (flat per job, % of the job, sales commission) is commission. */
export type PayLine = { label: string; cents: number; kind: "commission" | "hourly" };

/** Metres between two points (haversine). */
function metres(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) {
  const r = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/** Within this distance of the house, a GPS stamp counts as "on site". */
export const ON_SITE_METRES = 300;

export type OnSite = { minutes: number; gps: "verified" | "away" | "none" };

/**
 * Time on site per job: from the last "started" to the first "completed" after it. When the crew's phone shared its
 * location on both taps and both were within 300 m of the address, the time is marked GPS-verified.
 */
export async function onSiteTimes(
  tx: Tx,
  orgId: string,
  jobIds: string[],
): Promise<Map<string, OnSite>> {
  const out = new Map<string, OnSite>();
  if (jobIds.length === 0) return out;
  const hist = await tx
    .select({
      jobId: jobStatusHistory.jobId,
      to: jobStatusHistory.toStatus,
      at: jobStatusHistory.at,
      lat: jobStatusHistory.lat,
      lng: jobStatusHistory.lng,
    })
    .from(jobStatusHistory)
    .where(
      and(
        eq(jobStatusHistory.organizationId, orgId),
        inArray(jobStatusHistory.jobId, jobIds),
        inArray(jobStatusHistory.toStatus, ["started", "completed"]),
      ),
    )
    .orderBy(asc(jobStatusHistory.at));
  const places = await tx
    .select({ jobId: jobs.id, lat: addresses.lat, lng: addresses.lng })
    .from(jobs)
    .leftJoin(addresses, eq(addresses.id, jobs.addressId))
    .where(and(eq(jobs.organizationId, orgId), inArray(jobs.id, jobIds)));
  const place = new Map(
    places.map((p) => [
      p.jobId,
      p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null,
    ]),
  );
  const byJob = new Map<string, typeof hist>();
  for (const h of hist) byJob.set(h.jobId, [...(byJob.get(h.jobId) ?? []), h]);
  for (const [jobId, rows] of byJob) {
    let start: (typeof hist)[number] | null = null;
    let done: (typeof hist)[number] | null = null;
    for (const r of rows) {
      if (r.to === "started") start = r;
      else if (r.to === "completed" && start && !done) done = r;
    }
    if (!start || !done) continue;
    const minutes = Math.max(
      0,
      Math.round((done.at.getTime() - start.at.getTime()) / 60000),
    );
    const home = place.get(jobId);
    let gps: OnSite["gps"] = "none";
    if (
      start.lat != null &&
      start.lng != null &&
      done.lat != null &&
      done.lng != null
    ) {
      gps =
        home &&
        metres(home, { lat: Number(start.lat), lng: Number(start.lng) }) <=
          ON_SITE_METRES &&
        metres(home, { lat: Number(done.lat), lng: Number(done.lng) }) <=
          ON_SITE_METRES
          ? "verified"
          : home
            ? "away"
            : "none";
    }
    out.set(jobId, { minutes, gps });
  }
  return out;
}

/**
 * What one person earns on one job from their own pay rates: flat per job, a percent of the job split across the crew,
 * commission when they sold it, and hourly pay for the time on site.
 */
export function payOnJob(
  rates: Rate[],
  job: {
    netCents: number;
    crewSize: number;
    assigned: boolean;
    sold: boolean;
    day: string;
    onSiteMinutes: number | null;
  },
): PayLine[] {
  const lines: PayLine[] = [];
  const pct = (bps: number) => (bps / 100).toFixed(bps % 100 ? 2 : 0);
  if (job.assigned) {
    const flat = rateOn(rates, "per_job", job.day);
    if (flat) lines.push({ label: "Flat rate per job", cents: flat.amount, kind: "commission" });
    const share = rateOn(rates, "job_percent", job.day);
    if (share) {
      const crew = Math.max(1, job.crewSize);
      lines.push({
        label: `${pct(share.amount)}% of the job${crew > 1 ? `, split ${crew} ways` : ""}`,
        cents: Math.round(((job.netCents / crew) * share.amount) / 10000),
        kind: "commission",
      });
    }
    const hourly = rateOn(rates, "hourly", job.day);
    if (hourly && job.onSiteMinutes)
      lines.push({
        label: `${(job.onSiteMinutes / 60).toFixed(1)} h on site at $${(hourly.amount / 100).toFixed(2)}/h`,
        cents: Math.round((job.onSiteMinutes / 60) * hourly.amount),
        kind: "hourly",
      });
  }
  if (job.sold) {
    const com = rateOn(rates, "commission_percent", job.day);
    if (com)
      lines.push({
        label: `${pct(com.amount)}% commission`,
        cents: Math.round((job.netCents * com.amount) / 10000),
        kind: "commission",
      });
  }
  return lines;
}

const dayIn = (d: Date, tz: string) =>
  format(new TZDate(d.getTime(), tz), "yyyy-MM-dd");

/**
 * Profit on one job: what it earned (before tax) minus what the crew and salesperson are owed on it and the expenses
 * logged against it. Needs permission to see the business's numbers.
 */
export async function jobProfit(actor: Actor, jobId: string) {
  assertCan(actor, ["dashboard.financials", "accounting.view"]);
  return query(actor, null, async (tx) => {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.id, jobId),
          eq(jobs.organizationId, actor.organizationId),
          isNull(jobs.deletedAt),
        ),
      );
    if (!job) throw notFound("Job");
    const crew = await tx
      .select({ userId: jobAssignments.userId, name: user.name })
      .from(jobAssignments)
      .innerJoin(user, eq(user.id, jobAssignments.userId))
      .where(
        and(eq(jobAssignments.jobId, jobId), eq(jobAssignments.active, true)),
      );
    const people = new Map(crew.map((c) => [c.userId, c.name]));
    if (job.salespersonId && !people.has(job.salespersonId)) {
      const [s] = await tx
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, job.salespersonId));
      if (s) people.set(job.salespersonId, s.name);
    }
    const ids = [...people.keys()];
    const rates = ids.length
      ? await tx
          .select()
          .from(payRates)
          .where(
            and(
              eq(payRates.organizationId, actor.organizationId),
              inArray(payRates.userId, ids),
            ),
          )
      : [];
    const site =
      (await onSiteTimes(tx, actor.organizationId, [jobId])).get(jobId) ?? null;
    const net = job.subtotalCents - job.discountCents;
    const day = dayIn(
      job.completedAt ?? job.startsAt ?? new Date(),
      actor.timezone,
    );
    const labour = ids
      .map((uid) => {
        const lines = payOnJob(
          rates.filter((r) => r.userId === uid),
          {
            netCents: net,
            crewSize: crew.length,
            assigned: crew.some((c) => c.userId === uid),
            sold: job.salespersonId === uid,
            day,
            onSiteMinutes: site?.minutes ?? null,
          },
        );
        return {
          userId: uid,
          name: people.get(uid)!,
          lines,
          cents: lines.reduce((s, l) => s + l.cents, 0),
        };
      })
      .filter((p) => p.lines.length > 0);
    const costs = await tx
      .select({
        id: expenses.id,
        vendor: expenses.vendor,
        description: expenses.description,
        amountCents: expenses.amountCents,
        incurredOn: expenses.incurredOn,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.organizationId, actor.organizationId),
          eq(expenses.jobId, jobId),
          isNull(expenses.deletedAt),
        ),
      )
      .orderBy(asc(expenses.incurredOn));
    const labourCents = labour.reduce((s, p) => s + p.cents, 0);
    const expenseCents = costs.reduce((s, c) => s + c.amountCents, 0);
    const profitCents = net - labourCents - expenseCents;
    return {
      revenueCents: net,
      labour,
      labourCents,
      expenses: costs,
      expenseCents,
      profitCents,
      marginPct: net > 0 ? Math.round((profitCents / net) * 1000) / 10 : null,
      onSite: site,
      estimated: job.status !== "completed",
      missingRates: crew
        .filter((c) => !rates.some((r) => r.userId === c.userId))
        .map((c) => c.name),
    };
  });
}

/**
 * A person's own scoreboard for a date range: jobs finished, what they earned on them, time on site, and what that
 * works out to per hour on site. Only ever the signed-in person's numbers.
 */
export async function myPerformance(actor: Actor, from: Date, to: Date) {
  if (!actor.userId || !can(actor, "payroll.view_own")) return null;
  const me = actor.userId;
  return query(actor, null, async (tx) => {
    const rates = await tx
      .select()
      .from(payRates)
      .where(
        and(
          eq(payRates.organizationId, actor.organizationId),
          eq(payRates.userId, me),
        ),
      );
    const rows = await tx
      .select({
        id: jobs.id,
        number: jobs.number,
        title: jobs.title,
        completedAt: jobs.completedAt,
        net: sql<number>`(${jobs.subtotalCents} - ${jobs.discountCents})::bigint`,
        salespersonId: jobs.salespersonId,
        assigned: sql<boolean>`exists (select 1 from job_assignments x where x.job_id = ${q(jobs.id)} and x.active and x.user_id = ${me})`,
        crewSize: sql<number>`(select count(*)::int from job_assignments x where x.job_id = ${q(jobs.id)} and x.active)`,
        customerName: sql<string>`(select display_name from customers c where c.id = ${q(jobs.customerId)})`,
      })
      .from(jobs)
      .where(
        and(
          eq(jobs.organizationId, actor.organizationId),
          isNull(jobs.deletedAt),
          eq(jobs.status, "completed"),
          sql`${jobs.completedAt} >= ${from.toISOString()}::timestamptz and ${jobs.completedAt} < ${to.toISOString()}::timestamptz`,
          sql`(${jobs.salespersonId} = ${me} or exists (select 1 from job_assignments x where x.job_id = ${q(jobs.id)} and x.active and x.user_id = ${me}))`,
        ),
      )
      .orderBy(asc(jobs.completedAt));
    const site = await onSiteTimes(
      tx,
      actor.organizationId,
      rows.filter((r) => r.assigned).map((r) => r.id),
    );
    const list = rows.map((r) => {
      const s = r.assigned ? (site.get(r.id) ?? null) : null;
      const lines = payOnJob(rates, {
        netCents: Number(r.net),
        crewSize: Number(r.crewSize),
        assigned: r.assigned,
        sold: r.salespersonId === me,
        day: dayIn(r.completedAt!, actor.timezone),
        onSiteMinutes: s?.minutes ?? null,
      });
      return {
        id: r.id,
        number: r.number,
        title: r.title,
        customerName: r.customerName,
        completedAt: r.completedAt!.toISOString(),
        earnedCents: lines.reduce((t, l) => t + l.cents, 0),
        commissionCents: lines.filter((l) => l.kind === "commission").reduce((t, l) => t + l.cents, 0),
        day: dayIn(r.completedAt!, actor.timezone),
        lines,
        onSite: s,
      };
    });
    const earned = list.reduce((t, j) => t + j.earnedCents, 0);
    const timed = list.filter((j) => j.onSite && j.onSite.minutes > 0);
    const minutes = timed.reduce((t, j) => t + j.onSite!.minutes, 0);
    // Commission per hour actually worked: commission from jobs with a recorded on-site time, over that time.
    // Hourly pay is left out so the figure shows what the commission alone works out to.
    const commissionTimed = timed.reduce((t, j) => t + j.commissionCents, 0);
    return {
      jobs: list,
      earnedCents: earned,
      onSiteMinutes: minutes,
      perHourCents:
        minutes > 0 ? Math.round((commissionTimed / minutes) * 60) : null,
      commissionCents: list.reduce((t, j) => t + j.commissionCents, 0),
      gpsVerified: timed.filter((j) => j.onSite!.gps === "verified").length,
      timedJobs: timed.length,
      hasRates: rates.length > 0,
    };
  });
}

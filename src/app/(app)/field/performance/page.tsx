import type { Metadata } from "next";
import Link from "next/link";
import { TZDate } from "@date-fns/tz";
import { addDays, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, MapPinCheck } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { myPerformance } from "@/server/domain/jobs/profit";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { formatMoney } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My performance" };

const PERIODS = [
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "90", label: "Last 90 days" },
] as const;

const hm = (m: number) =>
  `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;

export default async function PerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string }>;
}) {
  const actor = await requirePagePermission("payroll.view_own");
  const sp = await searchParams;
  const period = PERIODS.find((p) => p.key === sp.p)?.key ?? "week";
  const now = new TZDate(new Date().getTime(), actor.timezone);
  const today = new TZDate(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    actor.timezone,
  );
  const from =
    period === "week"
      ? startOfWeek(today, { weekStartsOn: 1 })
      : period === "month"
        ? startOfMonth(today)
        : addDays(today, -89);
  const data = await myPerformance(
    actor,
    new Date(from.getTime()),
    new Date(addDays(today, 1).getTime()),
  );

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <Link
          href="/field"
          className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden /> My day
        </Link>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight">
          My performance
        </h1>
        <p className="text-[13.5px] text-muted-foreground">
          What you earned on your jobs, and what that works out to for each hour
          you were on site.
        </p>
      </div>
      <nav
        aria-label="Period"
        className="flex gap-1 rounded-lg bg-surface-2 p-1"
      >
        {PERIODS.map((p) => (
          <Link
            key={p.key}
            href={`/field/performance?p=${p.key}`}
            aria-current={p.key === period ? "page" : undefined}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5 text-center text-[13.5px] font-medium",
              p.key === period
                ? "bg-surface shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {p.label}
          </Link>
        ))}
      </nav>
      {!data || !data.hasRates ? (
        <Card>
          <EmptyState
            title="No pay rate on file yet"
            description="Once the office adds your pay rate, your earnings per job and per hour show up here."
          />
        </Card>
      ) : (
        <>
          <section
            aria-label="Summary"
            className="earn-card overflow-hidden rounded-xl border border-border"
          >
            <div className="p-4">
              <p className="text-[12.5px] text-muted-foreground">
                Commission per hour worked
              </p>
              <p className="earn-figure text-[40px] font-semibold leading-tight tabular">
                {data.perHourCents == null
                  ? "—"
                  : `${formatMoney(data.perHourCents)}/h`}
              </p>
              <p className="text-[12.5px] text-muted-foreground">
                {data.timedJobs === 0
                  ? "Tap Start and Complete on your jobs so we can time them."
                  : `Your commission divided by your time on site, from ${data.timedJobs} timed ${data.timedJobs === 1 ? "job" : "jobs"} (${data.gpsVerified} checked by GPS at the house).`}
              </p>
            </div>
            <div className="grid grid-cols-3 border-t border-border">
              <Stat label="Commission" value={formatMoney(data.commissionCents)} />
              <Stat
                label="Time on site"
                value={hm(data.onSiteMinutes)}
                border
              />
              <Stat label="Jobs" value={String(data.jobs.length)} border />
            </div>
          </section>
          <Card>
            <CardHeader title="Job by job" />
            {data.jobs.length === 0 ? (
              <EmptyState title="No finished jobs in this period" />
            ) : (
              <ul className="divide-y divide-border">
                {[...data.jobs].reverse().map((j) => (
                  <li key={j.id}>
                    <Link
                      href={`/jobs/${j.id}`}
                      className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium">
                          {j.customerName}
                        </p>
                        <p className="truncate text-[12.5px] text-muted-foreground">
                          {formatInTz(
                            new Date(j.completedAt),
                            actor.timezone,
                            "EEE MMM d",
                          )}{" "}
                          ·{" "}
                          {j.lines.map((l) => l.label).join(" + ") ||
                            "No pay on this job"}
                        </p>
                        {j.onSite && (
                          <p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted-foreground">
                            <MapPinCheck
                              className={cn(
                                "size-3.5",
                                j.onSite.gps === "verified"
                                  ? "text-success"
                                  : "text-subtle-foreground",
                              )}
                              aria-hidden
                            />
                            {hm(j.onSite.minutes)} on site
                            {j.onSite.minutes > 0 &&
                              j.commissionCents > 0 &&
                              `, ${formatMoney(Math.round((j.commissionCents / j.onSite.minutes) * 60))}/h`}
                          </p>
                        )}
                      </div>
                      <span className="earn-chip">
                        {formatMoney(j.earnedCents)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  border,
}: {
  label: string;
  value: string;
  border?: boolean;
}) {
  return (
    <div className={cn("p-3.5", border && "border-l border-border")}>
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="text-[18px] font-semibold tabular">{value}</p>
    </div>
  );
}

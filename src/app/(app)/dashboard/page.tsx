import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CalendarX, CheckCircle2, Circle, Clock, FileClock, ListTodo, UserX } from "lucide-react";
import { count, eq } from "drizzle-orm";
import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, format } from "date-fns";
import { requireActor } from "@/server/auth/context";
import { can, canAny } from "@/server/domain/_core/actor";
import { query } from "@/server/domain/_core/command";
import { dashboardData, periodRange, type Period } from "@/server/domain/dashboard";
import { completedVsCollected, profitAndLoss, receivablesAging } from "@/server/domain/accounting";
import { listPayments } from "@/server/domain/payments";
import { invitations, memberships, organizations, taxRates } from "@/server/db/schema";
import { emailProviderStatus } from "@/server/integrations/email";
import { ALL_NAV_ITEMS } from "@/components/shell/nav";
import { formatInTz, greeting } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { outstandingPayroll } from "@/server/domain/payroll";
import { planAnalytics } from "@/server/domain/plans";
import { homeFor } from "@/lib/industries";
import { cn } from "@/lib/utils";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/misc";
import { JobStatusBadge } from "@/components/crm/status";
import { BarChart } from "@/components/charts/bar-chart";

export const metadata: Metadata = { title: "Dashboard" };

const PERIODS: { key: Period; label: string; prev: string }[] = [
  { key: "day", label: "Today", prev: "yesterday" },
  { key: "week", label: "This week", prev: "last week" },
  { key: "month", label: "This month", prev: "last month" },
  { key: "year", label: "This year", prev: "last year" },
];

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const actor = await requireActor();
  // A vending business has its own home screen.
  if (homeFor(actor.industries) !== "/dashboard") redirect(homeFor(actor.industries));
  if (!can(actor, "dashboard.view")) {
    const home = ALL_NAV_ITEMS.find((i) => i.key !== "dashboard" && canAny(actor, i.anyOf));
    redirect(home?.href ?? "/account");
  }
  const sp = await searchParams;
  const period = (PERIODS.find((p) => p.key === sp.period)?.key ?? "month") as Period;
  const tz = actor.timezone;
  const [d, setup] = await Promise.all([
    dashboardData(actor, period),
    query(actor, null, async (tx) => {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
      const [{ members }] = await tx.select({ members: count() }).from(memberships).where(eq(memberships.organizationId, actor.organizationId));
      const [{ invites }] = await tx.select({ invites: count() }).from(invitations).where(eq(invitations.organizationId, actor.organizationId));
      const [{ taxes }] = await tx.select({ taxes: count() }).from(taxRates).where(eq(taxRates.organizationId, actor.organizationId));
      return { org, members, invites, taxes };
    }),
  ]);
  const steps = [
    { label: "Company details", done: Boolean(setup.org.phone && setup.org.addressLine1 && setup.org.email), href: "/settings" },
    { label: "Logo & branding", done: Boolean(setup.org.logoUrl), href: "/settings" },
    { label: "Price book", done: true, href: "/settings/pricebook" },
    { label: "Invite your team", done: setup.members > 1 || setup.invites > 0, href: "/team?invite=1" },
    { label: "Connect email sending", done: emailProviderStatus().connected, href: "/settings/integrations" },
    { label: "First customer", done: d.todayJobs.length > 0 || d.completed.count > 0 || d.newLeads > 0, href: "/customers?new=1" },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const money = can(actor, "accounting.view")
    ? await (async () => {
        const pr = periodRange(period, tz);
        const local = (dt: Date) => fmtTz(dt, tz, "yyyy-MM-dd");
        const [cvc, pl, aging, last, crew, plans] = await Promise.all([
          completedVsCollected(actor, pr.start.toISOString(), pr.end.toISOString()),
          profitAndLoss(actor, local(pr.start), local(pr.end)),
          receivablesAging(actor, local(new Date())),
          can(actor, "payments.view") ? listPayments(actor, { status: "succeeded" }) : Promise.resolve(null),
          outstandingPayroll(actor),
          can(actor, "service_plans.view") ? planAnalytics(actor, local(new Date())) : Promise.resolve(null),
        ]);
        return { cvc, pl, outstanding: aging.reduce((s, a) => s + a.amountCents, 0), last: last?.rows[0] ?? null, crew, arr: plans?.arrCents ?? null };
      })()
    : null;
  const p = PERIODS.find((x) => x.key === period)!;
  const delta = d.completed.prevRevenueCents ? Math.round(((d.completed.revenueCents - d.completed.prevRevenueCents) / d.completed.prevRevenueCents) * 100) : null;

  // 7-day schedule buckets
  const now = new TZDate(new Date().getTime(), tz);
  const days7 = Array.from({ length: 7 }, (_, i) => format(addDays(now, i), "yyyy-MM-dd"));
  const byDay = new Map(days7.map((k) => [k, { n: 0, v: 0 }]));
  for (const u of d.upcoming) {
    const k = fmtTz(u.startsAt, tz, "yyyy-MM-dd");
    const b = byDay.get(k);
    if (b) {
      b.n++;
      b.v += u.totalCents;
    }
  }
  // chart series (fill missing days/months with 0 so time is continuous)
  const dailyMap = new Map(d.daily.map((r) => [r.d, r.revenueCents]));
  const dailyBars = Array.from({ length: 30 }, (_, i) => {
    const key = format(addDays(now, i - 29), "yyyy-MM-dd");
    const v = dailyMap.get(key) ?? 0;
    return { key, label: format(addDays(now, i - 29), "d"), value: v, tooltip: `${format(addDays(now, i - 29), "EEE MMM d")}: ${formatMoney(v)}` };
  });
  const monthlyMap = new Map(d.monthly.map((r) => [r.m, r.revenueCents]));
  const monthlyBars = Array.from({ length: 12 }, (_, i) => {
    const m = addMonths(now, i - 11);
    const key = format(m, "yyyy-MM");
    const v = monthlyMap.get(key) ?? 0;
    return { key, label: format(m, "MMM"), value: v, tooltip: `${format(m, "MMMM yyyy")}: ${formatMoney(v)}` };
  });
  const attention = [
    { n: d.attention.unscheduled, label: "jobs waiting to be scheduled", href: "/calendar", icon: CalendarX },
    { n: d.attention.lateJobs, label: "past jobs not marked done", href: "/jobs?status=", icon: Clock },
    { n: d.attention.staleEstimates, label: "estimates unanswered for 3+ days", href: "/estimates?status=open", icon: FileClock },
    { n: d.attention.untouchedLeads, label: "new leads not contacted in 2+ days", href: "/leads?view=table", icon: UserX },
    { n: d.attention.overdueTasks, label: "overdue tasks", href: "/dashboard", icon: ListTodo },
  ].filter((a) => a.n > 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[13px] text-muted-foreground">{formatInTz(new Date(), tz, "EEEE, MMMM d, yyyy")}</p>
          <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight">
            {greeting(tz)}, {actor.userName.split(" ")[0]}
          </h1>
          <p className="text-[13.5px] text-muted-foreground">
            {d.todayJobs.length ? `${d.todayJobs.length} job${d.todayJobs.length > 1 ? "s" : ""} today` : "No jobs today"}
            {attention.length ? ` · ${plural(attention.reduce((s, a) => s + a.n, 0), "thing needs", "things need")} attention` : ""}
          </p>
        </div>
        <div className="flex gap-1 rounded-md bg-surface-2 p-1" role="tablist" aria-label="Period">
          {PERIODS.map((x) => (
            <Link key={x.key} href={`/dashboard?period=${x.key}`} role="tab" aria-selected={period === x.key} className={cn("rounded px-2.5 py-1 text-[13px] font-medium", period === x.key ? "bg-surface shadow-sm" : "text-muted-foreground")}>
              {x.label}
            </Link>
          ))}
        </div>
      </div>

      {doneCount < steps.length && (
        <Card>
          <CardHeader title="Finish setting up" actions={<Badge tone="primary">{doneCount}/{steps.length}</Badge>} />
          <CardBody className="flex flex-wrap gap-2">
            {steps.map((s) => (
              <Link key={s.label} href={s.href} className={cn("inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-[13px] hover:bg-surface-2", s.done && "text-muted-foreground")}>
                {s.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-subtle-foreground" />}
                {s.label}
              </Link>
            ))}
          </CardBody>
        </Card>
      )}

      {d.showMoney && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            label="Completed revenue"
            value={formatMoney(d.completed.revenueCents)}
            sub={delta === null ? `${plural(d.completed.count, "job")} · nothing ${p.prev}` : `${plural(d.completed.count, "job")} · ${delta >= 0 ? "+" : ""}${delta}% vs ${p.prev}`}
            hint="Completed jobs, before tax, after discounts"
          />
          <Kpi label="Booked, not done" value={formatMoney(d.booked.valueCents)} sub={`${d.booked.count} scheduled jobs ${p.label.toLowerCase()}`} />
          <Kpi label="Estimates out" value={formatMoney(d.openEstimates.valueCents)} sub={`${d.openEstimates.count} awaiting an answer`} />
          <Kpi label="New leads" value={String(d.newLeads)} sub={`${plural(d.wonEstimates.count, "estimate")} won · ${formatMoney(d.wonEstimates.valueCents)}`} />
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Today's jobs"
            actions={
              <Link href={`/calendar?view=day`} className="text-[13px] text-primary hover:underline">
                Open calendar
              </Link>
            }
          />
          {d.todayJobs.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">Nothing scheduled today.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {d.todayJobs.map((j) => (
                <li key={j.id}>
                  <Link href={`/jobs/${j.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-surface-2/60">
                    <span className="w-16 shrink-0 text-[13px] tabular text-muted-foreground">{fmtTz(j.startsAt, tz, "h:mm a")}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium">{j.customerName}</p>
                      <p className="truncate text-[12.5px] text-muted-foreground">{j.address ?? j.title}</p>
                    </div>
                    <div className="hidden -space-x-1.5 sm:flex">
                      {j.assignees.map((a) => (
                        <Avatar key={a.id} name={a.name} size={22} className="ring-2 ring-surface" />
                      ))}
                    </div>
                    <JobStatusBadge status={j.status} />
                    {d.showMoney && <span className="hidden w-20 text-right text-[13px] tabular md:block">{formatMoney(j.totalCents)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Needs attention" />
          <CardBody className="space-y-1.5">
            {attention.length === 0 && (
              <p className="flex items-center gap-2 text-[13.5px] text-muted-foreground">
                <CheckCircle2 className="size-4 text-success" /> All clear.
              </p>
            )}
            {attention.map((a) => (
              <Link key={a.label} href={a.href} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13.5px] hover:bg-surface-2">
                <a.icon className="size-4 text-warning" />
                <span className="font-semibold tabular">{a.n}</span> {a.label}
              </Link>
            ))}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card>
          <CardHeader title="Next 7 days" />
          <ul className="divide-y divide-border">
            {days7.map((k, i) => {
              const b = byDay.get(k)!;
              return (
                <li key={k}>
                  <Link href={`/calendar?view=day&date=${k}`} className="flex items-center justify-between px-5 py-2 text-[13.5px] hover:bg-surface-2/60">
                    <span className={cn(i === 0 && "font-semibold")}>{i === 0 ? "Today" : fmtTz(`${k}T12:00:00Z`, "UTC", "EEE, MMM d")}</span>
                    <span className="text-muted-foreground">
                      {b.n} job{b.n === 1 ? "" : "s"}
                      {d.showMoney && b.v > 0 && <span className="ml-2 tabular">{formatMoney(b.v, "CAD", { showCents: false })}</span>}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Crew today" />
          <ul className="divide-y divide-border">
            {d.crewToday.map((m) => (
              <li key={m.userId} className="flex items-center gap-2.5 px-5 py-2 text-[13.5px]">
                <Avatar name={m.name} color={m.color} size={24} />
                <span className="flex-1 truncate">{m.name}</span>
                {m.jobs === 0 ? (
                  <Badge tone="success">Available</Badge>
                ) : (
                  <span className="text-muted-foreground">
                    {m.jobs} job{m.jobs > 1 ? "s" : ""} · {Math.round((m.minutes / 60) * 10) / 10}h
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="My tasks" />
          {d.myTasks.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">No open tasks.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {d.myTasks.map((t) => {
                const href = t.entityType && t.entityId ? `/${t.entityType === "customer" ? "customers" : t.entityType === "lead" ? "leads" : t.entityType === "job" ? "jobs" : "estimates"}/${t.entityId}` : null;
                const overdue = t.dueAt && t.dueAt < new Date();
                const body = (
                  <div className="px-5 py-2 text-[13.5px]">
                    <p>{t.title}</p>
                    {t.dueAt && <p className={cn("text-[12px] text-muted-foreground", overdue && "text-danger")}>{overdue && <AlertTriangle className="mr-1 inline size-3" />}Due {fmtTz(t.dueAt, tz, "MMM d, h:mm a")}</p>}
                  </div>
                );
                return <li key={t.id}>{href ? <Link href={href} className="block hover:bg-surface-2/60">{body}</Link> : body}</li>;
              })}
            </ul>
          )}
        </Card>
      </div>

      {d.showMoney && (
        <div className="grid gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader title="Completed revenue · last 30 days" description="Per day, before tax" />
            <CardBody>
              <BarChart bars={dailyBars} ariaLabel="Completed revenue per day, last 30 days" labelEvery={5} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={`Team leaderboard · ${p.label.toLowerCase()}`} description="Completed revenue, split between people on each job" />
            {d.leaderboard.length === 0 ? (
              <CardBody className="text-[13.5px] text-muted-foreground">No completed jobs yet this period.</CardBody>
            ) : (
              <ol className="divide-y divide-border">
                {d.leaderboard.map((r, i) => (
                  <li key={r.userId} className="flex items-center gap-2.5 px-5 py-2 text-[13.5px]">
                    <span className="w-4 text-muted-foreground tabular">{i + 1}</span>
                    <Avatar name={r.name} size={24} />
                    <span className="flex-1 truncate">{r.name}</span>
                    <span className="text-muted-foreground">{plural(r.jobs, "job")}</span>
                    <span className="w-20 text-right font-medium tabular">{formatMoney(r.revenueCents, "CAD", { showCents: false })}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader title="Completed revenue · last 12 months" description="Per month, before tax" />
            <CardBody>
              <BarChart bars={monthlyBars} ariaLabel="Completed revenue per month, last 12 months" />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={`Money · ${p.label.toLowerCase()}`} actions={<Link href="/profit" className="text-[13px] text-primary hover:underline">Books</Link>} />
            {money ? (
              <CardBody className="space-y-2 text-[13.5px]">
                <MoneyRow label="Collected (before tax)" v={money.cvc.collectedCents} />
                <MoneyRow label="Expenses" v={-money.pl.operatingExpensesCents} />
                <MoneyRow label="Net profit" v={money.pl.netProfitCents} strong />
                <MoneyRow label="Owed to you now" v={money.outstanding} />
                {money.crew && money.crew.count > 0 && <MoneyRow label={`Crew pay approved, not yet paid (${money.crew.count})`} v={-money.crew.totalCents} />}
                {money.arr !== null && <MoneyRow label="Service plans, yearly value" v={money.arr} />}
                {money.last && (
                  <p className="pt-1 text-[12.5px] text-muted-foreground">
                    Last payment: {formatMoney(money.last.payment.amountCents)} from {money.last.customerName}, {fmtTz(money.last.payment.receivedAt ?? money.last.payment.createdAt, tz, "MMM d")}
                  </p>
                )}
              </CardBody>
            ) : (
              <CardBody className="text-[13px] text-muted-foreground">You don&apos;t have access to the books.</CardBody>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function MoneyRow({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between", strong && "border-t border-border pt-2 font-semibold")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className={cn("tabular", v < 0 && "text-danger")}>{v < 0 ? `−${formatMoney(-v)}` : formatMoney(v)}</span>
    </div>
  );
}

function Kpi({ label, value, sub, hint }: { label: string; value: string; sub?: string; hint?: string }) {
  return (
    <Card className="px-4 py-3" title={hint}>
      <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-[22px] font-semibold tabular">{value}</p>
      {sub && <p className="text-[12px] text-subtle-foreground">{sub}</p>}
    </Card>
  );
}

/** "1 job", "2 jobs"; pass the plural when it isn't just +s. */
function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

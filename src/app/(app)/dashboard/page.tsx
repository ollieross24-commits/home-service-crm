import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AlertTriangle, CalendarClock, CalendarX, CheckCircle2, Clock, FileClock, ListTodo, UserX } from "lucide-react";
import { and, count, eq, gt, isNotNull } from "drizzle-orm";
import { TZDate } from "@date-fns/tz";
import { addDays, format } from "date-fns";
import { requireActor } from "@/server/auth/context";
import { can, canAny } from "@/server/domain/_core/actor";
import { query } from "@/server/domain/_core/command";
import { dashboardData, periodRange, revenueForecast, revenuePanel, type Period } from "@/server/domain/dashboard";
import { completedVsCollected, profitAndLoss, receivablesAging } from "@/server/domain/accounting";
import { listPayments } from "@/server/domain/payments";
import { canvassPins, customers, estimates, invitations, invoices, jobs, memberships, organizations, services } from "@/server/db/schema";
import { firstWeekSteps, isGoal, isTeamSize } from "@/lib/onboarding";
import { emailStatus } from "@/server/integrations/email";
import { tradeSetupFacts } from "@/server/domain/trades";
import { ALL_NAV_ITEMS, LIVE_MODULES, QUICK_ACTIONS } from "@/components/shell/nav";
import { NAV_ICONS } from "@/components/shell/icons";

/** Icons for the create chips on phones, by module. Only these get a chip. */
const QUICK_ICON: Record<string, string> = { jobs: "Briefcase", leads: "Magnet", estimates: "FileText", customers: "Users", expenses: "ShoppingBag", invoices: "Receipt" };
import { formatInTz, greeting } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { outstandingPayroll } from "@/server/domain/payroll";
import { planAnalytics } from "@/server/domain/plans";
import { homeFor } from "@/lib/industries";
import { cn } from "@/lib/utils";
import { dueForServiceSummary } from "@/server/domain/rebook";
import { countBookingRequests } from "@/server/domain/jobs";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/misc";
import { JobStatusBadge } from "@/components/crm/status";
import { RevenuePanel } from "./revenue-panel";
import { FirstWeek } from "./first-week";
import { DemoPrompt } from "./demo-prompt";
import { JobWeather, NextSevenDays, NextSevenDaysWithWeather, TodayWeather } from "./weather";
import { listDemoBusinesses } from "@/server/domain/platform";
import { systemDb } from "@/server/db/client";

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
  const [d, setup, due, requests] = await Promise.all([
    dashboardData(actor, period),
    query(actor, null, async (tx) => {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
      const [{ members }] = await tx.select({ members: count() }).from(memberships).where(eq(memberships.organizationId, actor.organizationId));
      const [{ invites }] = await tx.select({ invites: count() }).from(invitations).where(eq(invitations.organizationId, actor.organizationId));
      const [{ svc }] = await tx.select({ svc: count() }).from(services).where(eq(services.organizationId, actor.organizationId));
      const [{ cust }] = await tx.select({ cust: count() }).from(customers).where(eq(customers.organizationId, actor.organizationId));
      const [{ jobN }] = await tx.select({ jobN: count() }).from(jobs).where(eq(jobs.organizationId, actor.organizationId));
      const [{ invN }] = await tx.select({ invN: count() }).from(invoices).where(eq(invoices.organizationId, actor.organizationId));
      const [{ priced }] = await tx.select({ priced: count() }).from(services).where(and(eq(services.organizationId, actor.organizationId), gt(services.defaultPriceCents, 0)));
      const [{ sent }] = await tx.select({ sent: count() }).from(estimates).where(and(eq(estimates.organizationId, actor.organizationId), isNotNull(estimates.sentAt)));
      const [{ doors }] = await tx.select({ doors: count() }).from(canvassPins).where(eq(canvassPins.organizationId, actor.organizationId));
      const trade = await tradeSetupFacts(tx, actor.organizationId, actor.industries ?? []);
      return { org, members, invites, svc, cust, jobN, invN, priced, sent, doors, trade };
    }),
    dueForServiceSummary(actor).catch(() => null),
    countBookingRequests(actor).catch(() => 0),
  ]);
  const [panel, forecast] = d.showMoney ? await Promise.all([revenuePanel(actor, "month", 0, setup.org.settings.monthlyRevenueGoalCents ?? null), revenueForecast(actor)]) : [null, null];
  const ob = setup.org.settings.onboarding;
  const firstWeek = firstWeekSteps(isGoal(ob?.goal) ? ob.goal : undefined, isTeamSize(ob?.teamSize) ? ob.teamSize : undefined, {
    pricedServices: setup.priced,
    customers: setup.cust,
    quotesSent: setup.sent,
    jobs: setup.jobN,
    invoices: setup.invN,
    cardPayments: Boolean(setup.org.stripeChargesEnabled),
    teammates: setup.members - 1 + setup.invites,
    doors: setup.doors,
    ...setup.trade,
  }, actor.industries);
  const extras = [
    { label: "Company details", done: Boolean(setup.org.phone && setup.org.addressLine1 && setup.org.email), href: "/settings" },
    { label: "Logo", done: Boolean(setup.org.logoUrl), href: "/settings" },
    { label: "Google review link", done: Boolean(setup.org.settings.googleReviewUrl), href: "/settings/operations" },
    { label: "Email sending", done: (await emailStatus(actor.organizationId)).connected, href: "/settings/integrations" },
  ];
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
  const quick = QUICK_ACTIONS.filter((a) => LIVE_MODULES.has(a.module) && a.module in QUICK_ICON && canAny(actor, a.anyOf)).slice(0, 6);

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
  const week7 = days7.map((k) => ({ day: k, ...byDay.get(k)! }));
  const attention = [
    { n: requests, label: requests === 1 ? "online booking request to answer" : "online booking requests to answer", href: "/jobs/requests", icon: CalendarClock },
    // Online requests are also unscheduled jobs; they have their own line above.
    { n: Math.max(0, d.attention.unscheduled - requests), label: "jobs waiting to be scheduled", href: "/calendar", icon: CalendarX },
    { n: d.attention.lateJobs, label: "past jobs not marked done", href: "/jobs?status=", icon: Clock },
    { n: d.attention.staleEstimates, label: "estimates unanswered for 3+ days", href: "/estimates?status=open", icon: FileClock },
    { n: d.attention.untouchedLeads, label: "new leads not contacted in 2+ days", href: "/leads?view=table", icon: UserX },
    { n: d.attention.overdueTasks, label: "overdue tasks", href: "/dashboard", icon: ListTodo },
  ].filter((a) => a.n > 0);

  // New owners (still on their trial, or past it) get a way to look around a fully loaded demo.
  const [orgRow] = actor.roleKey === "owner" ? await systemDb().select({ settings: organizations.settings, billingStatus: organizations.billingStatus }).from(organizations).where(eq(organizations.id, actor.organizationId)) : [];
  const showDemo = Boolean(orgRow && !orgRow.settings.demo && orgRow.billingStatus !== "active" && orgRow.billingStatus !== "exempt" && orgRow.billingStatus !== "comped");
  const hasDemo = showDemo ? (await listDemoBusinesses(actor.userId!)).length > 0 : false;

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
        <Suspense fallback={null}>
          <TodayWeather />
        </Suspense>
      </div>

      {showDemo && <DemoPrompt hasDemo={hasDemo} />}

      {quick.length > 0 && (
        // Phones: the things people make most, one tap away. The computer has the Create menu instead.
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:hidden">
          {quick.map((a) => {
            const Icon = NAV_ICONS[QUICK_ICON[a.module] ?? "FileText"];
            return (
              <Link key={a.href} href={a.href} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-surface px-4 text-[14.5px] font-medium shadow-[var(--shadow-sm)] transition-colors hover:border-border-strong active:scale-[0.97]">
                {Icon && <Icon className="size-[18px] text-primary" aria-hidden />}
                {a.label.replace(/^New /, "").replace(/^\w/, (c) => c.toUpperCase())}
              </Link>
            );
          })}
        </div>
      )}

      {can(actor, "settings.manage") && !ob?.hidden && <FirstWeek steps={firstWeek} extras={extras} />}

      {panel && <RevenuePanel initial={panel} forecast={forecast} tz={tz} currency={actor.currency} canSetGoal={can(actor, "settings.manage")} />}

      {d.showMoney && (
        <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-3", due && "sm:grid-cols-2 lg:grid-cols-4")}>
          <Kpi label="Booked, not done" value={formatMoney(d.booked.valueCents)} sub={`${d.booked.count} scheduled jobs ${p.label.toLowerCase()}`} />
          <Kpi label="Estimates out" value={formatMoney(d.openEstimates.valueCents)} sub={`${d.openEstimates.count} awaiting an answer`} />
          <Kpi label="New leads" value={String(d.newLeads)} sub={`${plural(d.wonEstimates.count, "estimate")} won · ${formatMoney(d.wonEstimates.valueCents)}`} />
          {due && (
            <Kpi
              label="Due for service"
              value={formatMoney(due.waitingCents, actor.currency, { showCents: false })}
              sub={due.count ? `${plural(due.count, "customer")} to book again` : due.soon ? `${due.soon} due in the next month` : "Nobody due right now"}
              hint="What your due and overdue customers usually spend"
              href="/customers/due"
            />
          )}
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
                    <Suspense fallback={null}>
                      <JobWeather id={j.id} />
                    </Suspense>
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
        <Suspense fallback={<NextSevenDays rows={week7} week={null} showMoney={d.showMoney} canReview={false} />}>
          <NextSevenDaysWithWeather rows={week7} showMoney={d.showMoney} />
        </Suspense>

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
        <div className="grid gap-5 lg:grid-cols-2">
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

function Kpi({ label, value, sub, hint, href }: { label: string; value: string; sub?: string; hint?: string; href?: string }) {
  const body = (
    <>
      <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-[22px] font-semibold tabular">{value}</p>
      {sub && <p className="text-[12px] text-subtle-foreground">{sub}</p>}
    </>
  );
  if (href)
    return (
      <Link href={href} title={hint} className="block rounded-[var(--radius-lg)] border border-border bg-surface px-4 py-3 shadow-[var(--shadow-sm)] transition-colors hover:border-border-strong">
        {body}
      </Link>
    );
  return (
    <Card className="px-4 py-3" title={hint}>
      {body}
    </Card>
  );
}

/** "1 job", "2 jobs"; pass the plural when it isn't just +s. */
function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

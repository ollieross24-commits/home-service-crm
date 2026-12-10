import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LayoutTemplate, Pencil, Plus, Repeat } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listPlans, planAnalytics } from "@/server/domain/plans";
import { listPlanTemplates } from "@/server/domain/plans/templates";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { UrlSearchInput } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { AreaChart } from "@/components/charts/area-chart";
import { formatMoney } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { FREQUENCY_LABEL, type Frequency } from "@/lib/plan-schedule";
import { PlanMix } from "./plan-mix";
import { ArchiveTemplateButton } from "./template-actions";

export const metadata: Metadata = { title: "Service plans" };

const STATUS: Record<
  string,
  { label: string; tone: "success" | "info" | "neutral" | "warning" | "danger" }
> = {
  active: { label: "Active", tone: "success" },
  pending_signature: { label: "Awaiting signature", tone: "info" },
  draft: { label: "Draft", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  expired: { label: "Expired", tone: "warning" },
  renewed: { label: "Renewed", tone: "neutral" },
};

const date = (d: string | null) =>
  d
    ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const actor = await requirePagePermission("service_plans.view");
  const sp = await searchParams;
  // Every plan by default, so a plan seen on a customer's page is always here too.
  const tab = ["active", "pending", "ended", "cancelled", "templates"].includes(
    sp.status ?? "",
  )
    ? sp.status!
    : "all";
  const today = formatInTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const [a, rows, templates] = await Promise.all([
    planAnalytics(actor, today),
    tab === "templates"
      ? Promise.resolve([])
      : listPlans(actor, { status: tab, q: sp.q }),
    listPlanTemplates(actor),
  ]);
  const cur = actor.currency;
  const canCreate = can(actor, "service_plans.create");
  const tabs = [
    { key: "all", label: "All", n: a.statusCounts.all },
    { key: "active", label: "Active", n: a.statusCounts.active },
    { key: "pending", label: "Not signed yet", n: a.statusCounts.pending },
    { key: "ended", label: "Ended", n: a.statusCounts.ended },
    { key: "cancelled", label: "Cancelled", n: a.statusCounts.cancelled },
    { key: "templates", label: "Templates", n: templates.length },
  ];
  return (
    <>
      <PageHeader
        title="Recurring plans"
        description="Maintenance agreements and the visits they book."
        actions={
          canCreate && (
            <div className="flex gap-2">
              <Link
                href="/service-plans/templates/new"
                className={buttonVariants({ variant: "secondary" })}
              >
                <LayoutTemplate /> New template
              </Link>
              <Link href="/service-plans/new" className={buttonVariants({})}>
                <Plus /> Add plan
              </Link>
            </div>
          )
        }
      />

      <nav
        aria-label="Plans"
        className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1 sm:flex"
      >
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={
              t.key === "all"
                ? "/service-plans"
                : `/service-plans?status=${t.key}`
            }
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13.5px] font-medium",
              tab === t.key
                ? "bg-primary-soft text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            <span className="text-[12px] text-subtle-foreground tabular">
              {t.n}
            </span>
          </Link>
        ))}
      </nav>

      <section
        aria-label="Plan numbers"
        className="mb-5 grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-surface sm:grid-cols-3 lg:grid-cols-5"
      >
        <Kpi
          label="ARR"
          value={formatMoney(a.arrCents, cur, { showCents: false })}
          sub={`${a.activeCount} active ${a.activeCount === 1 ? "plan" : "plans"}, per year`}
        />
        <Kpi
          label="Average plan"
          value={formatMoney(a.averageAnnualCents, cur, { showCents: false })}
          sub="Per year"
        />
        <Kpi
          label="Churn, 90 days"
          value={`${a.churn90.pct}%`}
          sub={`${a.churn90.cancelled} cancelled`}
        />
        <Kpi
          label="Visits in 14 days"
          value={String(a.dueNext14.visits)}
          sub={`${a.dueNext14.plans} ${a.dueNext14.plans === 1 ? "plan" : "plans"} with a visit due`}
        />
        <Kpi
          label="Renewals, 60 days"
          value={String(a.renewals60.length)}
          sub={
            a.renewals60.every((r) => r.autoRenew)
              ? "All renew on their own"
              : `${a.renewals60.filter((r) => !r.autoRenew).length} need you`
          }
        />
      </section>

      <div className="mb-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader
            title="ARR, last 12 months"
            description="Yearly value of the plans active at each month's end. Cancelled plans drop out from the month they ended."
          />
          <CardBody>
            <AreaChart
              ariaLabel="Annual recurring revenue at each month end"
              currency={cur}
              points={a.history.map((h) => ({
                key: h.month,
                label: new Date(`${h.month}-15T12:00:00Z`).toLocaleString(
                  "en-CA",
                  { month: "short" },
                ),
                value: h.arrCents,
              }))}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Plan mix"
            description="Active plans by yearly value"
          />
          <CardBody>
            <PlanMix
              currency={cur}
              plans={a.activeCount}
              cadence={a.frequencyMix}
              service={a.serviceMix}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mb-5">
        <CardHeader title="Renewals, next 60 days" />
        {a.renewals60.length === 0 ? (
          <CardBody className="pt-0 text-[13.5px] text-muted-foreground">
            No plans end in the next 60 days.
          </CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {a.renewals60.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/service-plans/${r.id}`}
                  className="flex items-center gap-3 px-5 py-2.5 text-[13.5px] hover:bg-surface-2/60"
                >
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {r.name}
                  </span>
                  <span className="text-muted-foreground">
                    Ends {date(r.endDate)}
                  </span>
                  {r.autoRenew ? (
                    <Badge tone="success">Renews itself</Badge>
                  ) : (
                    <Badge tone="warning">Needs a renewal</Badge>
                  )}
                  <span className="hidden w-24 text-right tabular sm:block">
                    {formatMoney(r.annualCents, cur, { showCents: false })}/yr
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {tab === "templates" ? (
        templates.length === 0 ? (
          <Card>
            <EmptyState
              icon={<LayoutTemplate />}
              title="No templates yet"
              description="Make one for each plan you sell, like Biannual windows or Tri-annual full exterior. Starting a customer's plan from it fills in everything but the customer."
              action={
                canCreate && (
                  <Link
                    href="/service-plans/templates/new"
                    className={buttonVariants({ size: "sm" })}
                  >
                    <Plus /> New template
                  </Link>
                )
              }
            />
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {templates.map((t) => (
              <Card key={t.id} className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{t.name}</p>
                    <p className="text-[12.5px] text-muted-foreground">
                      {t.frequency === "custom"
                        ? `Every ${t.customEvery} ${t.customUnit}`
                        : FREQUENCY_LABEL[t.frequency as Frequency]}{" "}
                      · {t.termMonths} months
                    </p>
                  </div>
                  <p className="text-right">
                    <span className="block text-[17px] font-semibold tabular">
                      {formatMoney(t.annualCents, cur, { showCents: false })}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      a year
                    </span>
                  </p>
                </div>
                {t.description && (
                  <p className="mt-2 text-[13px] text-muted-foreground">
                    {t.description}
                  </p>
                )}
                <p className="mt-2 text-[12.5px] text-subtle-foreground">
                  {t.items.map((i) => i.name).join(", ")} ·{" "}
                  {formatMoney(t.perVisitCents, cur)} a visit
                </p>
                {canCreate && (
                  <div className="mt-auto flex flex-wrap gap-2 pt-3">
                    <Link
                      href={`/service-plans/new?template=${t.id}`}
                      className={buttonVariants({ size: "sm" })}
                    >
                      <Plus /> Use for a customer
                    </Link>
                    <Link
                      href={`/service-plans/templates/${t.id}`}
                      className={buttonVariants({
                        size: "sm",
                        variant: "secondary",
                      })}
                    >
                      <Pencil /> Edit
                    </Link>
                    <ArchiveTemplateButton id={t.id} name={t.name} />
                  </div>
                )}
              </Card>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Suspense>
              <UrlSearchInput
                placeholder="Plan or customer"
                className="min-w-52 flex-1 sm:max-w-xs"
              />
            </Suspense>
            <span className="ml-auto text-[12.5px] text-muted-foreground">
              {rows.length} {rows.length === 1 ? "plan" : "plans"}
            </span>
          </div>
          <Card>
            {rows.length === 0 ? (
              <EmptyState
                icon={<Repeat />}
                title="No plans here"
                description="Create a plan for customers who want regular service."
              />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Plan</TH>
                    <TH>Customer</TH>
                    <TH className="hidden text-right md:table-cell">
                      Contract value
                    </TH>
                    <TH className="hidden sm:table-cell">Next visit</TH>
                    <TH>Status</TH>
                    <TH className="text-right">Per year</TH>
                  </TR>
                </THead>
                <TBody>
                  {rows.map((r) => {
                    const total =
                      r.plan.visitsPerTerm ||
                      Number(r.completedVisits) + Number(r.remaining);
                    const done = Number(r.completedVisits);
                    return (
                      <TR key={r.plan.id}>
                        <TD>
                          <Link
                            href={`/service-plans/${r.plan.id}`}
                            className="font-medium hover:text-primary hover:underline"
                          >
                            {r.plan.name}
                          </Link>
                          <p className="text-[12.5px] text-muted-foreground">
                            {r.plan.frequency === "custom"
                              ? `Every ${r.plan.customEvery} ${r.plan.customUnit}`
                              : FREQUENCY_LABEL[r.plan.frequency as Frequency]}
                          </p>
                        </TD>
                        <TD>{r.customerName}</TD>
                        <TD className="hidden text-right tabular md:table-cell">
                          {formatMoney(r.plan.contractValueCents, cur)}
                        </TD>
                        <TD className="hidden whitespace-nowrap sm:table-cell">
                          {date(r.nextVisit)}
                        </TD>
                        <TD>
                          <Badge tone={STATUS[r.plan.status].tone}>
                            {STATUS[r.plan.status].label}
                          </Badge>
                          {r.plan.status === "active" && total > 0 && (
                            <div className="mt-1.5 flex items-center gap-2">
                              <div
                                className="h-1 w-16 overflow-hidden rounded-full bg-surface-2"
                                aria-hidden
                              >
                                <div
                                  className="h-full rounded-full bg-success"
                                  style={{ width: `${(done / total) * 100}%` }}
                                />
                              </div>
                              <span className="text-[12px] text-muted-foreground tabular">
                                {done} of {total} visits
                              </span>
                            </div>
                          )}
                        </TD>
                        <TD className="text-right font-medium tabular">
                          {formatMoney(r.annualCents, cur)}/yr
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </Card>
        </>
      )}
    </>
  );
}

function Kpi({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="border-b border-r border-border px-4 py-3 last:border-r-0">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-[20px] font-semibold tabular">{value}</p>
      <p className="text-[12px] text-subtle-foreground">{sub}</p>
    </div>
  );
}

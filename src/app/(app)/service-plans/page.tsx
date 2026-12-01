import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus, Repeat } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listPlans, planAnalytics } from "@/server/domain/plans";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { BarChart } from "@/components/charts/bar-chart";
import { formatMoney } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { FREQUENCY_LABEL, type Frequency } from "@/lib/plan-schedule";

export const metadata: Metadata = { title: "Service plans" };

const STATUS: Record<string, { label: string; tone: "success" | "info" | "neutral" | "warning" | "danger" }> = {
  active: { label: "Active", tone: "success" },
  pending_signature: { label: "Awaiting signature", tone: "info" },
  draft: { label: "Draft", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  expired: { label: "Expired", tone: "warning" },
  renewed: { label: "Renewed", tone: "neutral" },
};

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const actor = await requirePagePermission("service_plans.view");
  const sp = await searchParams;
  const today = formatInTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const [a, rows] = await Promise.all([planAnalytics(actor, today), listPlans(actor, { status: sp.status ?? "active", q: sp.q })]);
  const maxMix = Math.max(1, ...a.serviceMix.map((m) => m.arrCents));
  const maxFreq = Math.max(1, ...a.frequencyMix.map((m) => m.arrCents));
  return (
    <>
      <PageHeader
        title="Service plans"
        description="Recurring maintenance customers and the revenue they bring every year."
        actions={
          can(actor, "service_plans.create") && (
            <Link href="/service-plans/new" className={buttonVariants({})}>
              <Plus /> New plan
            </Link>
          )
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Active plans" value={String(a.activeCount)} sub={`${a.pendingCount} waiting to be signed`} />
        <Kpi label="Annual recurring revenue" value={formatMoney(a.arrCents)} sub="Per-visit price × visits per year, before tax" />
        <Kpi label="Renewals next 60 days" value={String(a.renewals60.length)} sub={formatMoney(a.renewals60.reduce((s, r) => s + r.annualCents, 0)) + " a year at stake"} />
        <Kpi label="Visits remaining" value={String(a.remainingVisits.count)} sub={`${formatMoney(a.remainingVisits.valueCents)} still to be earned`} />
      </div>
      <div className="mb-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="ARR · last 12 months" description="Annual value of plans active at each month end" />
          <CardBody>
            <BarChart ariaLabel="Annual recurring revenue at each month end" bars={a.history.map((h) => ({ key: h.month, label: new Date(`${h.month}-15`).toLocaleString("en-CA", { month: "short" }), value: h.arrCents, tooltip: `${h.month}: ${formatMoney(h.arrCents)}` }))} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Renewing soon" />
          {a.renewals60.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">No plans end in the next 60 days.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {a.renewals60.map((r) => (
                <li key={r.id}>
                  <Link href={`/service-plans/${r.id}`} className="flex items-center justify-between px-5 py-2 text-[13.5px] hover:bg-surface-2/60">
                    <span className="truncate">
                      #{r.number} {r.name}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {r.endDate} {r.autoRenew ? <Badge tone="success">Auto</Badge> : <Badge tone="warning">Manual</Badge>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Service-line mix" description="Share of ARR" />
          <CardBody className="space-y-2.5">
            {a.serviceMix.length === 0 && <p className="text-[13px] text-muted-foreground">No active plans.</p>}
            {a.serviceMix.map((m) => (
              <Mix key={m.name} name={m.name} value={formatMoney(m.arrCents, "CAD", { showCents: false })} pct={m.arrCents / maxMix} />
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Frequency mix" />
          <CardBody className="space-y-2.5">
            {a.frequencyMix.length === 0 && <p className="text-[13px] text-muted-foreground">No active plans.</p>}
            {a.frequencyMix.map((m) => (
              <Mix key={m.name} name={`${m.name} · ${m.count}`} value={formatMoney(m.arrCents, "CAD", { showCents: false })} pct={m.arrCents / maxFreq} />
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Plan revenue by year" description="Completed plan visits, before tax" />
          <CardBody className="space-y-1.5 text-[13.5px]">
            {a.revenueByYear.length === 0 && <p className="text-muted-foreground">No completed plan visits yet.</p>}
            {a.revenueByYear.map((y) => (
              <div key={y.year} className="flex justify-between">
                <span>{y.year}</span>
                <span className="tabular">{formatMoney(y.revenueCents)}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-border pt-1.5 font-medium">
              <span>Contract value (active)</span>
              <span className="tabular">{formatMoney(a.contractValueCents)}</span>
            </div>
          </CardBody>
        </Card>
      </div>
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Suspense>
            <UrlSearchInput placeholder="Search customer or plan" className="min-w-52 flex-1" />
            <UrlSelect param="status" label="Status" options={[{ value: "", label: "Active" }, { value: "pending", label: "Not signed yet" }, { value: "cancelled", label: "Cancelled" }, { value: "expired", label: "Expired" }, { value: "renewed", label: "Renewed (past terms)" }]} />
          </Suspense>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={<Repeat />} title="No plans here" description="Create a plan for customers who want regular service." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Customer</TH>
                <TH className="hidden md:table-cell">Frequency</TH>
                <TH>Next visit</TH>
                <TH className="hidden sm:table-cell text-right">Left</TH>
                <TH className="text-right">Annual</TH>
                <TH className="hidden lg:table-cell text-right">Contract</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.plan.id}>
                  <TD>
                    <Link href={`/service-plans/${r.plan.id}`} className="font-medium hover:text-primary hover:underline">
                      {r.customerName}
                    </Link>
                    <p className="text-[12.5px] text-muted-foreground">
                      #{r.plan.number} {r.plan.name}
                    </p>
                  </TD>
                  <TD className="hidden text-muted-foreground md:table-cell">{r.plan.frequency === "custom" ? `Every ${r.plan.customEvery} ${r.plan.customUnit}` : FREQUENCY_LABEL[r.plan.frequency as Frequency]}</TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{r.nextVisit ?? "—"}</TD>
                  <TD className="hidden text-right tabular sm:table-cell">{r.remaining}</TD>
                  <TD className="text-right tabular font-medium">{formatMoney(r.annualCents)}</TD>
                  <TD className="hidden text-right tabular lg:table-cell">{formatMoney(r.plan.contractValueCents)}</TD>
                  <TD>
                    <Badge tone={STATUS[r.plan.status].tone}>{STATUS[r.plan.status].label}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-[22px] font-semibold tabular">{value}</p>
      <p className="text-[12px] text-subtle-foreground">{sub}</p>
    </Card>
  );
}

function Mix({ name, value, pct }: { name: string; value: string; pct: number }) {
  return (
    <div className="text-[13px]">
      <div className="mb-1 flex justify-between gap-2">
        <span className="truncate">{name}</span>
        <span className="tabular text-muted-foreground">{value}</span>
      </div>
      <div className="h-1.5 rounded bg-surface-2">
        <div className="h-1.5 rounded bg-primary" style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  );
}

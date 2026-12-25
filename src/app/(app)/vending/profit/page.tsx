import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requirePagePermission } from "@/server/auth/context";
import { vendingProfit } from "@/server/domain/vending";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { todayIso, formatDayRange, formatDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Vending profit" };

function range(today: string, p: string) {
  const y = today.slice(0, 4);
  if (p === "year") return [`${y}-01-01`, today];
  if (p === "last_year") return [`${Number(y) - 1}-01-01`, `${Number(y) - 1}-12-31`];
  if (p === "quarter") {
    const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1;
    return [`${y}-${String(q).padStart(2, "0")}-01`, today];
  }
  return [`${today.slice(0, 7)}-01`, today];
}

function Kpi({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-small text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-xl tabular", strong ? "font-bold" : "font-semibold", v < 0 && "text-danger")}>{formatMoney(v)}</p>
    </Card>
  );
}

export default async function VendingProfitPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const actor = await requirePagePermission("vending.view");
  const sp = await searchParams;
  const period = ["month", "quarter", "year", "last_year"].includes(sp.period ?? "") ? sp.period! : "month";
  const [from, to] = range(todayIso(actor.timezone), period);
  const d = await vendingProfit(actor, from, to);
  const t = d.totals;
  return (
    <>
      <PageHeader title="Vending profit" description={`${formatDayRange(from, to)}. Product cost comes from what sold between visits; host commissions are each location's payouts split by machine sales.`} />
      <div className="mb-4">
        <Suspense>
          <UrlSelect param="period" label="Period" options={[{ value: "", label: "This month" }, { value: "quarter", label: "This quarter" }, { value: "year", label: "This year" }, { value: "last_year", label: "Last year" }]} />
        </Suspense>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Sales" v={t.salesCents} />
        <Kpi label="Product cost" v={-t.productCostCents} />
        <Kpi label="Fees" v={-t.feesCents} />
        <Kpi label="Host commissions" v={-t.hostCents} />
        <Kpi label="Machine profit" v={t.profitCents} strong />
        <Kpi label="Machines sold · margin" v={t.machineMarginCents} />
      </div>
      <Card className="mb-4">
        <CardHeader title="By machine" />
        {d.machines.length === 0 ? (
          <EmptyState title="No machines" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Machine</TH>
                <TH className="hidden md:table-cell">Location</TH>
                <TH className="text-right">Sales</TH>
                <TH className="hidden text-right lg:table-cell">Product</TH>
                <TH className="hidden text-right lg:table-cell">Fees</TH>
                <TH className="hidden text-right sm:table-cell">Host</TH>
                <TH className="text-right">Profit</TH>
                <TH className="hidden text-right sm:table-cell">Margin</TH>
                <TH className="hidden text-right md:table-cell">Units / rentals</TH>
              </TR>
            </THead>
            <TBody>
              {d.machines.map((m) => (
                <TR key={m.id}>
                  <TD>
                    <Link href={`/vending/machines/${m.id}`} className="font-medium hover:underline">
                      {m.code}
                    </Link>{" "}
                    <span className="text-muted-foreground">{m.name}</span>
                  </TD>
                  <TD className="hidden md:table-cell">{m.site ?? "—"}</TD>
                  <TD className="text-right tabular">{formatMoney(m.salesCents)}</TD>
                  <TD className="hidden text-right tabular lg:table-cell">{formatMoney(m.productCostCents)}</TD>
                  <TD className="hidden text-right tabular lg:table-cell">{formatMoney(m.feesCents)}</TD>
                  <TD className="hidden text-right tabular sm:table-cell">{formatMoney(m.hostCents)}</TD>
                  <TD className={cn("text-right tabular font-medium", m.profitCents < 0 && "text-danger")}>{formatMoney(m.profitCents)}</TD>
                  <TD className="hidden text-right tabular sm:table-cell">{m.marginPct != null ? `${m.marginPct}%` : "—"}</TD>
                  <TD className="hidden text-right tabular md:table-cell">
                    {m.kind === "rental_kiosk" ? `${m.rentals} rentals${m.unitsLost ? ` · ${m.unitsLost} lost` : ""}` : m.unitsSold}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Machines sold" />
        {d.sales.length === 0 ? (
          <EmptyState title="None sold in this period" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Machine</TH>
                <TH>Buyer</TH>
                <TH>Sold</TH>
                <TH className="text-right">Price</TH>
                <TH className="text-right">Cost</TH>
                <TH className="text-right">Margin</TH>
              </TR>
            </THead>
            <TBody>
              {d.sales.map((s) => (
                <TR key={s.id}>
                  <TD>
                    <Link href={`/vending/machines/${s.id}`} className="font-medium hover:underline">
                      {s.code}
                    </Link>
                  </TD>
                  <TD>{s.buyer ?? "—"}</TD>
                  <TD className="tabular">{formatDay(s.soldOn)}</TD>
                  <TD className="text-right tabular">{formatMoney(s.priceCents)}</TD>
                  <TD className="text-right tabular">{s.costCents != null ? formatMoney(s.costCents) : "—"}</TD>
                  <TD className="text-right tabular font-medium">{s.marginCents != null ? formatMoney(s.marginCents) : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}

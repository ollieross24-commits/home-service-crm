import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requirePagePermission } from "@/server/auth/context";
import { balanceSheet, cashFlow, completedVsCollected, hstReport, journal, profitAndLoss, receivablesAging, trialBalance } from "@/server/domain/accounting";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { RANGE_OPTIONS, resolveRange } from "@/lib/ranges";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Profit & books" };

const SOURCE: Record<string, string> = { payment: "Customer payments", refund: "Refunds", expense: "Expenses", invoice: "Invoices", payroll: "Payroll" };

export default async function ProfitPage({ searchParams }: { searchParams: Promise<{ range?: string; tab?: string }> }) {
  const actor = await requirePagePermission("accounting.view");
  const sp = await searchParams;
  const r = resolveRange(sp.range, actor.timezone);
  const tab = sp.tab ?? "overview";
  const today = formatInTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const [pl, cf, aging, cvc, hst, bs, tb, jr] = await Promise.all([
    profitAndLoss(actor, r.from, r.to),
    cashFlow(actor, r.from, r.to),
    receivablesAging(actor, today),
    completedVsCollected(actor, r.fromIso, r.toIso),
    hstReport(actor, r.from, r.to),
    balanceSheet(actor, r.to),
    trialBalance(actor),
    tab === "journal" ? journal(actor, r.from, r.to) : Promise.resolve([]),
  ]);
  const tabs = [
    ["overview", "Profit & cash"],
    ["hst", "GST/HST"],
    ["balance", "Balance sheet"],
    ["journal", "Journal"],
  ];
  return (
    <>
      <PageHeader title="Profit & books" description={`${r.label} · built from your invoices, payments and expenses automatically.`}>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-md bg-surface-2 p-1">
            {tabs.map(([k, l]) => (
              <Link key={k} href={`/profit?tab=${k}${sp.range ? `&range=${sp.range}` : ""}`} className={cn("rounded px-2.5 py-1 text-[13px] font-medium", tab === k ? "bg-surface shadow-sm" : "text-muted-foreground")}>
                {l}
              </Link>
            ))}
          </div>
          <Suspense>
            <UrlSelect param="range" label="Period" options={RANGE_OPTIONS.map((o) => ({ value: o.value === "month" ? "" : o.value, label: o.label }))} />
          </Suspense>
        </div>
      </PageHeader>
      {!tb.balanced && <Alert tone="danger" title="The books don't balance">Debits and credits differ. This should never happen — please report it.</Alert>}

      {tab === "overview" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Completed revenue" value={formatMoney(cvc.completedCents)} sub="Jobs finished, before tax" />
            <Kpi label="Collected revenue" value={formatMoney(cvc.collectedCents)} sub="Payments received, before tax, less refunds" />
            <Kpi label="Net profit" value={formatMoney(pl.netProfitCents)} sub="Revenue − refunds − expenses − crew pay" tone={pl.netProfitCents < 0 ? "danger" : undefined} />
            <Kpi label="Net cash flow" value={formatMoney(cf.netCents)} sub="Money in − money out" tone={cf.netCents < 0 ? "danger" : undefined} />
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader title="Profit & loss" description="Accrual basis: revenue counts when invoiced" />
              <Table>
                <TBody>
                  <Row label="Service revenue" v={pl.revenueCents} />
                  <Row label="Refunds & returns" v={-pl.refundsCents} />
                  <Row label="Net revenue" v={pl.netRevenueCents} strong />
                  {pl.expenseLines
                    .filter((l) => l.amountCents)
                    .map((l) => (
                      <Row key={l.code} label={l.name} v={-l.amountCents} muted />
                    ))}
                  <Row label="Crew compensation" v={-pl.crewCompensationCents} />
                  <Row label="Operating expenses" v={-pl.operatingExpensesCents} />
                  <Row label="Net profit" v={pl.netProfitCents} strong />
                </TBody>
              </Table>
            </Card>
            <div className="space-y-5">
              <Card>
                <CardHeader title="Cash flow" description="Bank, cash and Stripe balances" />
                <Table>
                  <TBody>
                    {cf.bySource.map((s) => (
                      <TR key={s.source}>
                        <TD>{SOURCE[s.source] ?? s.source}</TD>
                        <TD className="text-right tabular text-success">{s.inflowCents ? `+${formatMoney(s.inflowCents)}` : ""}</TD>
                        <TD className="text-right tabular text-danger">{s.outflowCents ? `−${formatMoney(s.outflowCents)}` : ""}</TD>
                      </TR>
                    ))}
                    <Row label="Net" v={cf.netCents} strong />
                  </TBody>
                </Table>
              </Card>
              <Card>
                <CardHeader title="Money owed to you" description="Unpaid invoices by days past due, as of today" />
                <CardBody className="grid grid-cols-5 gap-2 text-center">
                  {aging.map((a) => (
                    <Link key={a.bucket} href="/invoices?status=unpaid" className="rounded-md bg-surface-2 px-1 py-2 hover:bg-surface-2/70">
                      <p className="text-[11.5px] text-muted-foreground">{a.bucket === "current" ? "Not due" : `${a.bucket} days`}</p>
                      <p className={cn("text-[14px] font-semibold tabular", a.bucket !== "current" && a.amountCents > 0 && "text-danger")}>{formatMoney(a.amountCents, "CAD", { showCents: false })}</p>
                      <p className="text-[11px] text-subtle-foreground">{a.count}</p>
                    </Link>
                  ))}
                </CardBody>
              </Card>
            </div>
          </div>
        </div>
      )}

      {tab === "hst" && (
        <Card className="max-w-2xl">
          <CardHeader title="GST/HST return figures" description={`${r.label}. Use these numbers when you file with the CRA. This app doesn't file for you.`} />
          <Table>
            <TBody>
              <Row label="Sales and other revenue (line 101)" v={hst.salesCents} />
              <Row label="GST/HST collected (line 105)" v={hst.taxCollectedCents} />
              <Row label="Input tax credits (line 108)" v={hst.inputTaxCreditsCents} />
              <Row label={hst.netTaxCents >= 0 ? "Net tax to remit (line 109)" : "Refund claimed (line 109)"} v={hst.netTaxCents} strong />
            </TBody>
          </Table>
          <CardBody className="text-[12.5px] text-muted-foreground">
            Collected tax comes from issued invoices (less refunds). Input tax credits come from the GST/HST you entered on expenses. Check with your accountant before filing — this report has not been reviewed by a tax professional.
          </CardBody>
        </Card>
      )}

      {tab === "balance" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Assets" description={`As of ${r.to}`} />
            <Table>
              <TBody>
                {bs.assets.map((a) => (
                  <Row key={a.code} label={`${a.code} ${a.name}`} v={a.amountCents} />
                ))}
                <Row label="Total assets" v={bs.totalAssetsCents} strong />
              </TBody>
            </Table>
          </Card>
          <Card>
            <CardHeader title="Liabilities & equity" />
            <Table>
              <TBody>
                {bs.liabilities.map((a) => (
                  <Row key={a.code} label={`${a.code} ${a.name}`} v={a.amountCents} />
                ))}
                <Row label="Total liabilities" v={bs.totalLiabilitiesCents} strong />
                {bs.equity.map((a) => (
                  <Row key={a.code + a.name} label={`${a.code} ${a.name}`} v={a.amountCents} />
                ))}
                <Row label="Total equity" v={bs.totalEquityCents} strong />
              </TBody>
            </Table>
          </Card>
        </div>
      )}

      {tab === "journal" && (
        <Card>
          <CardHeader title="Journal" description="Every entry posted to the books in this period. Entries are never edited — corrections are separate reversing entries." actions={<a className="text-[13px] text-primary hover:underline" href={`/api/export/journal?from=${r.from}&to=${r.to}`}>Export CSV</a>} />
          <Table>
            <THead>
              <TR>
                <TH>Date</TH>
                <TH>Memo</TH>
                <TH>Account</TH>
                <TH className="text-right">Debit</TH>
                <TH className="text-right">Credit</TH>
              </TR>
            </THead>
            <TBody>
              {jr.flatMap((e) =>
                e.lines.map((l, i) => (
                  <TR key={`${e.id}-${i}`} className={i === 0 ? "border-t-2 border-border" : "border-0"}>
                    <TD className="whitespace-nowrap text-muted-foreground">{i === 0 ? e.entry_date : ""}</TD>
                    <TD>{i === 0 ? e.memo : ""}</TD>
                    <TD className="text-muted-foreground">
                      {l.code} {l.name}
                    </TD>
                    <TD className="text-right tabular">{l.debit ? formatMoney(l.debit) : ""}</TD>
                    <TD className="text-right tabular">{l.credit ? formatMoney(l.credit) : ""}</TD>
                  </TR>
                )),
              )}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "danger" }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-[20px] font-semibold tabular", tone === "danger" && "text-danger")}>{value}</p>
      <p className="text-[12px] text-subtle-foreground">{sub}</p>
    </Card>
  );
}

function Row({ label, v, strong, muted }: { label: string; v: number; strong?: boolean; muted?: boolean }) {
  return (
    <TR className={strong ? "bg-surface-2/50 font-semibold" : ""}>
      <TD className={muted ? "pl-8 text-muted-foreground" : ""}>{label}</TD>
      <TD className={cn("text-right tabular", v < 0 && "text-danger")}>{v < 0 ? `−${formatMoney(-v)}` : formatMoney(v)}</TD>
    </TR>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requirePagePermission } from "@/server/auth/context";
import { balanceSheet, cashFlow, completedVsCollected, journal, profitAndLoss, receivablesAging, trialBalance } from "@/server/domain/accounting";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { formatInTz, formatDay } from "@/lib/dates";
import { RANGE_OPTIONS, resolveRange } from "@/lib/ranges";
import { cn } from "@/lib/utils";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Profit & books" };

const SOURCE: Record<string, string> = { payment: "Customer payments", refund: "Refunds", expense: "Expenses", invoice: "Invoices", payroll: "Payroll", pay_stub: "Payroll" };

export default async function ProfitPage({ searchParams }: { searchParams: Promise<{ range?: string; tab?: string }> }) {
  const actor = await requirePagePermission("accounting.view");
  const sp = await searchParams;
  const r = resolveRange(sp.range, actor.timezone);
  const tab = sp.tab ?? "overview";
  const today = formatInTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const [pl, cf, aging, cvc, bs, tb, jr] = await Promise.all([
    profitAndLoss(actor, r.from, r.to),
    cashFlow(actor, r.from, r.to),
    receivablesAging(actor, today),
    completedVsCollected(actor, r.fromIso, r.toIso),
    balanceSheet(actor, r.to),
    trialBalance(actor),
    tab === "journal" ? journal(actor, r.from, r.to) : Promise.resolve([]),
  ]);
  const tabs = [
    ["overview", "Profit & cash"],
    ["balance", "Balance sheet"],
    ["journal", "Journal"],
  ];
  return (
    <>
      <PageHeader title="Profit & books" description={`${r.label} · built from your invoices, payments and expenses automatically.`}>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-md bg-surface-2 p-1">
            {tabs.map(([k, l]) => (
              <Link key={k} href={`/profit?tab=${k}${sp.range ? `&range=${sp.range}` : ""}`} className={cn("rounded px-2.5 py-1 text-small font-medium", tab === k ? "bg-surface shadow-sm" : "text-muted-foreground")}>
                {l}
              </Link>
            ))}
          </div>
          <Suspense>
            <UrlSelect param="range" label="Period" options={RANGE_OPTIONS.map((o) => ({ value: o.value === "month" ? "" : o.value, label: o.label }))} />
          </Suspense>
        </div>
      </PageHeader>
      {!tb.balanced && <Alert tone="danger" title="The books don't balance">Debits and credits differ. This should never happen. Please report it.</Alert>}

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
                        <TD>{SOURCE[s.source] ?? codeWords(s.source)}</TD>
                        <TD className="text-right tabular text-success">{s.inflowCents ? `+${formatMoney(s.inflowCents)}` : ""}</TD>
                        <TD className="text-right tabular text-danger">{s.outflowCents ? `−${formatMoney(s.outflowCents)}` : ""}</TD>
                      </TR>
                    ))}
                    <Row label="Net" v={cf.netCents} strong span={2} />
                  </TBody>
                </Table>
              </Card>
              <Card>
                <CardHeader title="Money owed to you" description="Unpaid invoices by days past due, as of today" />
                <CardBody className="grid grid-cols-5 gap-2 text-center">
                  {aging.map((a) => (
                    <Link key={a.bucket} href="/invoices?status=unpaid" className="rounded-md bg-surface-2 px-1 py-2 hover:bg-surface-2/70">
                      <p className="text-caption text-muted-foreground">{a.bucket === "current" ? "Not due" : `${a.bucket} days`}</p>
                      <p className={cn("text-body font-semibold tabular", a.bucket !== "current" && a.amountCents > 0 && "text-danger")}>{formatMoney(a.amountCents, "CAD", { showCents: false })}</p>
                      <p className="text-micro text-subtle-foreground">{a.count}</p>
                    </Link>
                  ))}
                </CardBody>
              </Card>
            </div>
          </div>
        </div>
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
          <CardHeader title="Journal" description="Every entry posted to the books in this period. Entries are never edited; a correction is a separate reversing entry." actions={<a className="text-small text-primary hover:underline" href={`/api/export/journal?from=${r.from}&to=${r.to}`}>Export CSV</a>} />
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
                    <TD className="whitespace-nowrap text-muted-foreground">{i === 0 ? formatDay(String(e.entry_date)) : ""}</TD>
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
      <p className="text-caption font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-page font-semibold tabular", tone === "danger" && "text-danger")}>{value}</p>
      <p className="text-caption text-subtle-foreground">{sub}</p>
    </Card>
  );
}

function Row({ label, v, strong, muted, span }: { label: string; v: number; strong?: boolean; muted?: boolean; span?: number }) {
  return (
    <TR className={strong ? "bg-surface-2/50 font-semibold" : ""}>
      <TD className={muted ? "pl-8 text-muted-foreground" : ""}>{label}</TD>
      <TD colSpan={span} className={cn("text-right tabular", v < 0 && "text-danger")}>{v < 0 ? `−${formatMoney(-v)}` : formatMoney(v)}</TD>
    </TR>
  );
}

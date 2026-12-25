import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { REPORTS, runReport } from "@/server/domain/reports";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { RANGE_OPTIONS, resolveRange } from "@/lib/ranges";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/dates";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ r?: string; range?: string }> }) {
  const actor = await requirePagePermission("reports.view");
  const sp = await searchParams;
  const available = Object.entries(REPORTS).filter(([, d]) => can(actor, d.permission));
  const key = sp.r && REPORTS[sp.r] && can(actor, REPORTS[sp.r].permission) ? sp.r : available[0][0];
  const range = resolveRange(sp.range ?? "year", actor.timezone);
  const t = await runReport(actor, key, range, actor.timezone);
  const qs = (extra: Record<string, string>) => new URLSearchParams({ ...(sp.range ? { range: sp.range } : { range: "year" }), ...extra }).toString();
  return (
    <>
      <PageHeader title="Reports" description="Pick a report and period. Money is before tax unless noted." />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Reports">
          {available.map(([k, d]) => (
            <Link key={k} href={`/reports?${qs({ r: k })}`} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-body text-muted-foreground hover:bg-surface-2", k === key && "bg-surface-2 font-medium text-foreground")}>
              {d.title}
            </Link>
          ))}
          <Link href="/profit" className="whitespace-nowrap rounded-md px-3 py-1.5 text-body text-muted-foreground hover:bg-surface-2">
            Profit & balance sheet
          </Link>
        </nav>
        <Card>
          <CardHeader
            title={t.title}
            description={`${t.description} ${range.label}.`}
            actions={
              <>
                <Suspense>
                  <UrlSelect param="range" label="Period" options={RANGE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
                </Suspense>
                {can(actor, "reports.export") && (
                  <>
                    <a href={`/api/export/report?${qs({ name: key })}&format=csv`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                      <Download /> CSV
                    </a>
                    <a href={`/api/export/report?${qs({ name: key })}&format=json`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                      JSON
                    </a>
                  </>
                )}
              </>
            }
          />
          {t.rows.length === 0 ? (
            <EmptyState title="No data for this period" />
          ) : (
            <Table>
              <THead>
                <TR>
                  {t.columns.map((c, i) => (
                    <TH key={c.key} className={i > 0 ? "text-right" : ""}>
                      {c.label}
                    </TH>
                  ))}
                </TR>
              </THead>
              <TBody>
                {t.rows.map((r, idx) => (
                  <TR key={idx}>
                    {t.columns.map((c, i) => (
                      <TD key={c.key} className={i > 0 ? "text-right tabular" : "font-medium"}>
                        {c.money ? formatMoney(Number(r[c.key])) : cell(r[c.key])}
                      </TD>
                    ))}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}

const cell = (v: unknown) => {
  const text = String(v ?? "—");
  // Months arrive as "2027-01" and days as "2027-01-08"; downloads keep that form.
  if (/^\d{4}-\d{2}$/.test(text)) return formatDay(`${text}-01`).replace(/ 1,/, "");
  return formatDay(text);
};

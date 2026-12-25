import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus, Receipt } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listInvoices } from "@/server/domain/invoices";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { InvoiceStatusBadge } from "@/components/crm/status";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { formatDay } from "@/lib/dates";

export const metadata: Metadata = { title: "Invoices" };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const actor = await requirePagePermission("invoices.view");
  const sp = await searchParams;
  const d = await listInvoices(actor, { q: sp.q, status: sp.status, page: Number(sp.page) || 1 });
  return (
    <>
      <PageHeader
        title="Invoices"
        actions={
          can(actor, "invoices.create") && (
            <div className="flex gap-2">
            <Link href="/invoices/batch" className={buttonVariants({ variant: "secondary" })}>
              Invoice finished jobs
            </Link>
            <Link href="/invoices/new" className={buttonVariants({})}>
              <Plus /> New invoice
            </Link>
            </div>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label="Outstanding" value={formatMoney(d.summary.outstandingCents)} href="/invoices?status=unpaid" />
        <Kpi label="Overdue" value={formatMoney(d.summary.overdueCents)} sub={`${d.summary.overdueCount} invoices`} href="/invoices?status=overdue" danger={d.summary.overdueCents > 0} />
        <Kpi label="Drafts" value={String(d.summary.drafts)} sub="Not sent yet" href="/invoices?status=draft" />
      </div>
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Suspense>
            <UrlSearchInput placeholder="Search customer or invoice #" className="min-w-60 flex-1" />
            <UrlSelect
              param="status"
              label="Status"
              options={[
                { value: "", label: "All" },
                { value: "unpaid", label: "Unpaid" },
                { value: "overdue", label: "Overdue" },
                { value: "draft", label: "Draft" },
                { value: "paid", label: "Paid" },
                { value: "void", label: "Void" },
              ]}
            />
          </Suspense>
        </div>
        {d.rows.length === 0 ? (
          <EmptyState icon={<Receipt />} title="No invoices" description="Create invoices from completed jobs, or start one here." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>#</TH>
                <TH>Customer</TH>
                <TH className="hidden sm:table-cell">Issued</TH>
                <TH className="hidden md:table-cell">Due</TH>
                <TH>Status</TH>
                <TH className="text-right">Total</TH>
                <TH className="text-right">Balance</TH>
              </TR>
            </THead>
            <TBody>
              {d.rows.map((i) => (
                <TR key={i.id}>
                  <TD className="tabular text-muted-foreground">{i.number}</TD>
                  <TD>
                    <Link href={`/invoices/${i.id}`} className="font-medium hover:text-primary hover:underline">
                      {i.customerName}
                    </Link>
                  </TD>
                  <TD className="hidden text-muted-foreground sm:table-cell">{i.issuedAt ? fmtTz(i.issuedAt, actor.timezone, "MMM d, yyyy") : "—"}</TD>
                  <TD className="hidden text-muted-foreground md:table-cell">{formatDay(i.dueDate) ?? "—"}</TD>
                  <TD>
                    <InvoiceStatusBadge status={i.status} overdue={i.overdue} />
                  </TD>
                  <TD className="text-right tabular">{formatMoney(i.totalCents)}</TD>
                  <TD className="text-right tabular font-medium">{i.status === "void" ? "—" : formatMoney(i.balanceCents)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={d.page} pageSize={d.pageSize} total={d.total} hrefFor={(p) => `/invoices?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), page: String(p) })}`} />
      </Card>
    </>
  );
}

function Kpi({ label, value, sub, href, danger }: { label: string; value: string; sub?: string; href: string; danger?: boolean }) {
  return (
    <Link href={href}>
      <Card className="px-4 py-3 hover:border-border-strong">
        <p className="text-caption font-medium text-muted-foreground">{label}</p>
        <p className={`mt-1 text-page font-semibold tabular ${danger ? "text-danger" : ""}`}>{value}</p>
        {sub && <p className="text-caption text-subtle-foreground">{sub}</p>}
      </Card>
    </Link>
  );
}

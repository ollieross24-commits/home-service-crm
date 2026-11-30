import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FileText, Plus } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listEstimates } from "@/server/domain/estimates";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EstimateStatusBadge } from "@/components/crm/status";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";

export const metadata: Metadata = { title: "Estimates" };

export default async function EstimatesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const actor = await requirePagePermission("estimates.view");
  const sp = await searchParams;
  const status = sp.status === "open" ? ["draft", "sent", "viewed"] : sp.status ? [sp.status] : undefined;
  const data = await listEstimates(actor, { q: sp.q, status, page: Number(sp.page) || 1 });
  const sum = (s: string[]) => data.summary.filter((x) => s.includes(x.status)).reduce((a, x) => ({ n: a.n + x.n, v: a.v + x.value }), { n: 0, v: 0 });
  const awaiting = sum(["sent", "viewed"]);
  const won = sum(["accepted", "converted"]);
  const decided = won.n + sum(["declined"]).n;
  return (
    <>
      <PageHeader
        title="Estimates"
        description="Quotes sent to customers and leads, and what happened to them."
        actions={
          can(actor, "estimates.create") && (
            <Link href="/estimates/new" className={buttonVariants({})}>
              <Plus /> New estimate
            </Link>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Drafts" value={String(sum(["draft"]).n)} />
        <Kpi label="Awaiting answer" value={String(awaiting.n)} sub={formatMoney(awaiting.v)} />
        <Kpi label="Accepted" value={String(won.n)} sub={formatMoney(won.v)} />
        <Kpi label="Close rate" value={decided ? `${Math.round((won.n / decided) * 100)}%` : "—"} sub="Accepted ÷ (accepted + declined)" />
      </div>
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Suspense>
            <UrlSearchInput placeholder="Search by customer, title or number" className="min-w-60 flex-1" />
            <UrlSelect
              param="status"
              label="Status"
              options={[
                { value: "", label: "All" },
                { value: "open", label: "Open" },
                { value: "draft", label: "Draft" },
                { value: "sent", label: "Sent" },
                { value: "viewed", label: "Viewed" },
                { value: "accepted", label: "Accepted" },
                { value: "declined", label: "Declined" },
              ]}
            />
          </Suspense>
        </div>
        {data.rows.length === 0 ? (
          <EmptyState icon={<FileText />} title="No estimates" description="Create an estimate from the price book and send it for online approval." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>#</TH>
                <TH>Customer</TH>
                <TH className="hidden md:table-cell">Title</TH>
                <TH>Status</TH>
                <TH className="hidden lg:table-cell">Created by</TH>
                <TH className="hidden sm:table-cell">Date</TH>
                <TH className="text-right">Total</TH>
              </TR>
            </THead>
            <TBody>
              {data.rows.map((e) => (
                <TR key={e.id}>
                  <TD className="tabular text-muted-foreground">
                    <Link href={`/estimates/${e.id}`} className="hover:underline">
                      {e.number}
                    </Link>
                  </TD>
                  <TD>
                    <Link href={`/estimates/${e.id}`} className="font-medium hover:text-primary hover:underline">
                      {e.recipientName}
                    </Link>
                    {!e.customerId && <span className="ml-1.5 text-[12px] text-muted-foreground">lead</span>}
                  </TD>
                  <TD className="hidden max-w-60 truncate text-muted-foreground md:table-cell">{e.title ?? "—"}</TD>
                  <TD>
                    <EstimateStatusBadge status={e.status} />
                  </TD>
                  <TD className="hidden text-muted-foreground lg:table-cell">{e.createdByName ?? "—"}</TD>
                  <TD className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">{fmtTz(e.createdAt, actor.timezone, "MMM d, yyyy")}</TD>
                  <TD className="text-right tabular font-medium">{formatMoney(e.totalCents)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          hrefFor={(p) => `/estimates?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), page: String(p) })}`}
        />
      </Card>
    </>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-[20px] font-semibold tabular">{value}</p>
      {sub && <p className="text-[12px] text-subtle-foreground">{sub}</p>}
    </Card>
  );
}

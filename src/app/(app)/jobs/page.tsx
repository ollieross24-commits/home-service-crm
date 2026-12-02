import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Briefcase, Plus } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listJobs } from "@/server/domain/jobs";
import { Card } from "@/components/ui/card";
import { Avatar, EmptyState, PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { JobStatusBadge, PaymentBadge } from "@/components/crm/status";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";

export const metadata: Metadata = { title: "Jobs" };

const STATUS_FILTERS: Record<string, string[]> = {
  upcoming: ["scheduled", "rescheduled", "en_route", "started"],
  unscheduled: ["unscheduled"],
  completed: ["completed"],
  cancelled: ["cancelled"],
};

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>;
}) {
  const actor = await requirePagePermission([
    "jobs.view",
    "jobs.view_assigned",
  ]);
  const sp = await searchParams;
  const statusKey = sp.status ?? "upcoming";
  const data = await listJobs(actor, {
    q: sp.q,
    status: STATUS_FILTERS[statusKey],
    from:
      statusKey === "upcoming"
        ? new Date(new Date().setHours(0, 0, 0, 0))
        : undefined,
    sort:
      statusKey === "completed" ||
      statusKey === "cancelled" ||
      statusKey === "all"
        ? "recent"
        : "upcoming",
    page: Number(sp.page) || 1,
  });
  const showPrices = can(actor, "jobs.view_prices") || can(actor, "jobs.view");
  return (
    <>
      <PageHeader
        title="Jobs"
        actions={
          can(actor, "jobs.create") && (
            <Link href="/jobs/new" className={buttonVariants({})}>
              <Plus /> New job
            </Link>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Suspense>
            <UrlSearchInput
              placeholder="Search by customer, title or job #"
              className="min-w-60 flex-1"
            />
            <UrlSelect
              param="status"
              label="Status"
              options={[
                { value: "", label: "Upcoming" },
                { value: "unscheduled", label: "Unscheduled" },
                { value: "completed", label: "Completed" },
                { value: "cancelled", label: "Cancelled" },
                { value: "all", label: "All" },
              ]}
            />
          </Suspense>
        </div>
        {data.rows.length === 0 ? (
          <EmptyState icon={<Briefcase />} title="No jobs here" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>#</TH>
                <TH>Customer</TH>
                <TH className="hidden md:table-cell">Job</TH>
                <TH>When</TH>
                <TH className="hidden lg:table-cell">Crew</TH>
                <TH>Status</TH>
                {showPrices && <TH className="text-right">Total</TH>}
              </TR>
            </THead>
            <TBody>
              {data.rows.map((j) => (
                <TR key={j.id}>
                  <TD className="tabular text-muted-foreground">{j.number}</TD>
                  <TD>
                    <Link
                      href={`/jobs/${j.id}`}
                      className="font-medium hover:text-primary hover:underline"
                    >
                      {j.customerName}
                    </Link>
                    <p className="max-w-56 truncate text-[12.5px] text-muted-foreground">
                      {j.address}
                    </p>
                  </TD>
                  <TD className="hidden max-w-60 md:table-cell">
                    <span className="flex items-center gap-1.5">
                      {j.color && (
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: j.color }}
                        />
                      )}
                      <span className="truncate">{j.title}</span>
                    </span>
                  </TD>
                  <TD className="whitespace-nowrap text-muted-foreground">
                    {j.startsAt
                      ? fmtTz(j.startsAt, actor.timezone, "EEE MMM d, h:mm a")
                      : "—"}
                  </TD>
                  <TD className="hidden lg:table-cell">
                    <div className="flex -space-x-1.5">
                      {j.assignees.map((a) => (
                        <Avatar
                          key={a.id}
                          name={a.name}
                          size={24}
                          className="ring-2 ring-surface"
                        />
                      ))}
                      {j.assignees.length === 0 && (
                        <span className="text-[12.5px] text-muted-foreground">
                          Unassigned
                        </span>
                      )}
                    </div>
                  </TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      <JobStatusBadge status={j.status} />
                      {j.status === "completed" && (
                        <PaymentBadge status={j.paymentStatus} />
                      )}
                    </div>
                  </TD>
                  {showPrices && (
                    <TD className="text-right tabular">
                      {formatMoney(j.totalCents)}
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          hrefFor={(p) =>
            `/jobs?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), page: String(p) })}`
          }
        />
      </Card>
    </>
  );
}

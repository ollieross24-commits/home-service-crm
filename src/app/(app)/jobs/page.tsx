import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Briefcase, CalendarClock, Plus } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { countBookingRequests, listJobs } from "@/server/domain/jobs";
import { jobsWeather } from "@/server/domain/weather";
import { Card } from "@/components/ui/card";
import { Avatar, EmptyState, PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { JobStatusBadge, PaymentBadge } from "@/components/crm/status";
import { WxChip, WxCredit } from "@/components/crm/weather";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";

export const metadata: Metadata = { title: "Jobs" };

/** Visits still to come, the ones a forecast can help with. */
const BOOKED = new Set(["scheduled", "rescheduled", "en_route", "started"]);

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
  const requests = await countBookingRequests(actor).catch(() => 0);
  const showPrices = can(actor, "jobs.view_prices") || can(actor, "jobs.view");
  // Forecasts for the booked visits in the week ahead. It's extra: without it the list shows as before.
  const booked = data.rows.filter((j) => BOOKED.has(j.status));
  const weather = booked.length
    ? ((await jobsWeather(actor, booked).catch(() => null))?.jobs ?? {})
    : {};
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
      {requests > 0 && (
        <Link
          href="/jobs/requests"
          className="mb-4 flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-[14px] transition-colors hover:bg-primary/10"
        >
          <CalendarClock className="size-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium">
              {requests === 1 ? "1 online booking request" : `${requests} online booking requests`}
            </span>{" "}
            <span className="text-muted-foreground">waiting for you to confirm or change.</span>
          </span>
          <span className="shrink-0 font-medium text-primary">Review</span>
        </Link>
      )}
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
                <TH className="hidden sm:table-cell">#</TH>
                <TH className="pl-5 sm:pl-3">Customer</TH>
                <TH className="hidden md:table-cell">Job</TH>
                <TH className="hidden sm:table-cell">When</TH>
                <TH className="hidden lg:table-cell">Crew</TH>
                <TH className="hidden sm:table-cell">Status</TH>
                {showPrices && <TH className="text-right">Total</TH>}
              </TR>
            </THead>
            <TBody>
              {data.rows.map((j) => (
                <TR key={j.id}>
                  <TD className="hidden tabular text-muted-foreground sm:table-cell">
                    {j.number}
                  </TD>
                  <TD className="pl-5 sm:pl-3">
                    <Link
                      href={`/jobs/${j.id}`}
                      className="font-medium hover:text-primary hover:underline"
                    >
                      {j.customerName}
                    </Link>
                    <p className="max-w-56 truncate text-[12.5px] text-muted-foreground">
                      {j.address}
                    </p>
                    {/* On a phone the number, time, forecast and status sit under the name instead of in columns. */}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground sm:hidden">
                      <span className="tabular">#{j.number}</span>
                      {j.startsAt && (
                        <span className="whitespace-nowrap">
                          {fmtTz(j.startsAt, actor.timezone, "EEE MMM d, h:mm a")}
                        </span>
                      )}
                      {weather[j.id] && <WxChip view={weather[j.id]} small />}
                      <JobStatusBadge status={j.status} />
                      {j.status === "completed" && (
                        <PaymentBadge status={j.paymentStatus} />
                      )}
                    </div>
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
                  <TD className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                    {j.startsAt ? (
                      <span className="inline-flex items-center gap-1.5">
                        {fmtTz(j.startsAt, actor.timezone, "EEE MMM d, h:mm a")}
                        {weather[j.id] && <WxChip view={weather[j.id]} small />}
                      </span>
                    ) : (
                      "—"
                    )}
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
                  <TD className="hidden sm:table-cell">
                    <div className="flex flex-wrap gap-1">
                      <JobStatusBadge status={j.status} />
                      {j.status === "completed" && (
                        <PaymentBadge status={j.paymentStatus} />
                      )}
                    </div>
                  </TD>
                  {showPrices && (
                    <TD className="text-right align-top tabular sm:align-middle">
                      {formatMoney(j.totalCents)}
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {Object.keys(weather).length > 0 && (
          <p className="px-5 pt-2.5 text-right">
            <WxCredit />
          </p>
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

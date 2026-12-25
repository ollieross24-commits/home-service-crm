import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TZDate } from "@date-fns/tz";
import { addDays, format, startOfWeek } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { currentEntry, listTimeEntries, paidMinutes } from "@/server/domain/people";
import { assignableMembers } from "@/server/domain/jobs";
import { PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { buttonVariants } from "@/components/ui/button";
import { TimeClock } from "@/components/crm/time-clock";
import { fmtTz, isoToLocalInput } from "@/lib/tz-input";
import { Timesheet } from "./timesheet";
import { ChevronLeft, ChevronRight } from "lucide-react";

export const metadata: Metadata = { title: "Time clock" };

export default async function TimePage({ searchParams }: { searchParams: Promise<{ week?: string; person?: string }> }) {
  const actor = await requirePagePermission(["team.time_clock", "team.manage_time"]);
  const sp = await searchParams;
  const tz = actor.timezone;
  const anchor = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? new TZDate(`${sp.week}T12:00:00`, tz) : new TZDate(new Date().getTime(), tz);
  const weekStart = startOfWeek(anchor, { weekStartsOn: 0 }) as TZDate;
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = addDays(weekStart, 7) as TZDate;
  const manager = can(actor, "team.manage_time");
  const [entry, rows, members] = await Promise.all([
    can(actor, "team.time_clock") ? currentEntry(actor) : Promise.resolve(null),
    listTimeEntries(actor, { userId: manager ? sp.person || undefined : undefined, from: new Date(weekStart.getTime()), to: new Date(weekEnd.getTime()) }),
    manager ? assignableMembers(actor) : Promise.resolve([]),
  ]);
  const prev = format(addDays(weekStart, -7), "yyyy-MM-dd");
  const next = format(addDays(weekStart, 7), "yyyy-MM-dd");
  return (
    <div className="space-y-5">
      <PageHeader title="Time clock" description={manager ? "Hours worked by the team. Approved time feeds payroll; paid time is locked." : "Your hours. Unpaid breaks are taken off automatically."} />
      {can(actor, "team.time_clock") && <TimeClock entry={entry ? { clockInAt: entry.clockInAt.toISOString(), breakMinutes: entry.breakMinutes, breakStartedAt: entry.breakStartedAt?.toISOString() ?? null } : null} />}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/time?week=${prev}${sp.person ? `&person=${sp.person}` : ""}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
          <ChevronLeft aria-hidden /> Previous week
        </Link>
        <span className="text-body font-medium">
          {fmtTz(weekStart, tz, "MMM d")} – {fmtTz(addDays(weekStart, 6), tz, "MMM d, yyyy")}
        </span>
        <Link href={`/time?week=${next}${sp.person ? `&person=${sp.person}` : ""}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
          Next week <ChevronRight aria-hidden />
        </Link>
        {manager && (
          <Suspense>
            <UrlSelect param="person" label="Person" options={[{ value: "", label: "Everyone" }, ...members.map((m) => ({ value: m.userId, label: m.name }))]} />
          </Suspense>
        )}
      </div>
      <Timesheet
        tz={tz}
        manager={manager}
        members={members.map((m) => ({ userId: m.userId, name: m.name }))}
        rows={rows.map((r) => ({
          id: r.entry.id,
          userId: r.entry.userId,
          name: r.name,
          day: fmtTz(r.entry.clockInAt, tz, "EEE MMM d"),
          inText: fmtTz(r.entry.clockInAt, tz, "h:mm a"),
          outText: r.entry.clockOutAt ? fmtTz(r.entry.clockOutAt, tz, "h:mm a") : "—",
          inLocal: isoToLocalInput(r.entry.clockInAt, tz),
          outLocal: r.entry.clockOutAt ? isoToLocalInput(r.entry.clockOutAt, tz) : "",
          breakMinutes: r.entry.breakMinutes,
          minutes: paidMinutes(r.entry),
          open: !r.entry.clockOutAt,
          approved: !!r.entry.approvedAt,
          locked: !!r.entry.lockedByPayRunId,
          source: r.entry.source,
          note: r.entry.note,
        }))}
      />
    </div>
  );
}

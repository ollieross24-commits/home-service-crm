import type { Metadata } from "next";
import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { calendarJobs } from "@/server/domain/jobs";
import { getOrganization, listHolidays } from "@/server/domain/organizations";
import { jobsWeather } from "@/server/domain/weather";
import { schedulingOptions } from "../jobs/jobs-data";
import { CalendarView } from "./calendar-view";

export const metadata: Metadata = { title: "Calendar" };

type SP = { view?: string; date?: string };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const actor = await requirePagePermission("calendar.view");
  const sp = await searchParams;
  const org = await getOrganization(actor);
  const tz = org.timezone;
  const view = (["day", "week", "month", "revenue"].includes(sp.view ?? "") ? sp.view : "week") as "day" | "week" | "month" | "revenue";
  const anchor = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? new TZDate(`${sp.date}T12:00:00`, tz) : new TZDate(new Date().getTime(), tz);
  let from: TZDate, to: TZDate;
  if (view === "day") {
    from = new TZDate(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), tz);
    to = addDays(from, 1) as TZDate;
  } else if (view === "month") {
    from = startOfWeek(startOfMonth(anchor), { weekStartsOn: 0 }) as TZDate;
    to = addDays(endOfWeek(endOfMonth(anchor), { weekStartsOn: 0 }), 1) as TZDate;
    from.setHours(0, 0, 0, 0);
    to.setHours(0, 0, 0, 0);
  } else {
    from = startOfWeek(anchor, { weekStartsOn: 0 }) as TZDate;
    from.setHours(0, 0, 0, 0);
    to = addDays(from, 7) as TZDate;
  }
  // Day view loads its whole week too, so the phone's week strip can mark the days that have work.
  const weekFrom = startOfWeek(anchor, { weekStartsOn: 0 }) as TZDate;
  weekFrom.setHours(0, 0, 0, 0);
  const [fetchFrom, fetchTo] = view === "day" ? [weekFrom, addDays(weekFrom, 7)] : [from, to];
  const [jobs, opts, holidays] = await Promise.all([calendarJobs(actor, new Date(fetchFrom.getTime()), new Date(fetchTo.getTime())), schedulingOptions(actor), listHolidays(actor)]);
  // The forecast for the booked jobs on screen and the days ahead. It's extra: without it the calendar shows as before.
  const wx = await jobsWeather(actor, jobs.scheduled).catch(() => null);
  const serialize = (j: (typeof jobs.scheduled)[number]) => ({
    id: j.id,
    number: j.number,
    title: j.title,
    status: j.status,
    startsAt: j.startsAt?.toISOString() ?? null,
    endsAt: j.endsAt?.toISOString() ?? null,
    customerName: j.customerName,
    address: j.address,
    totalCents: j.totalCents,
    assignees: j.assignees,
    color: j.color,
    crewId: j.crewId,
  });
  const hours = Object.values(org.businessHours).filter(Boolean) as { open: string; close: string }[];
  const minOpen = hours.length ? Math.min(...hours.map((h) => Number(h.open.slice(0, 2)))) : 8;
  const maxClose = hours.length ? Math.max(...hours.map((h) => Math.ceil(Number(h.close.slice(0, 2)) + Number(h.close.slice(3)) / 60))) : 18;
  return (
    <CalendarView
      view={view}
      viewChosen={!!sp.view}
      weekFrom={format(weekFrom, "yyyy-MM-dd")}
      anchor={format(anchor, "yyyy-MM-dd")}
      from={format(from, "yyyy-MM-dd")}
      dayCount={Math.round((to.getTime() - from.getTime()) / 86400_000)}
      today={format(new TZDate(new Date().getTime(), tz), "yyyy-MM-dd")}
      tz={tz}
      scheduled={jobs.scheduled.map(serialize)}
      unscheduled={jobs.unscheduled.map(serialize)}
      members={opts.members}
      crews={opts.crews}
      interval={opts.interval}
      dayStartHour={Math.max(0, minOpen - 1)}
      dayEndHour={Math.min(24, maxClose + 1)}
      holidays={holidays.map((h) => ({ date: h.date, name: h.name }))}
      weather={
        wx?.located
          ? { jobs: wx.jobs, days: Object.fromEntries(Object.entries(wx.days).flatMap(([d, v]) => (v.summary ? [[d, { summary: v.summary, verdict: v.verdict }]] : []))) }
          : null
      }
      canSchedule={can(actor, "calendar.schedule")}
      canCreate={can(actor, "jobs.create")}
      showMoney={can(actor, "jobs.view_prices") || can(actor, "jobs.view")}
      nav={{ prev: format(view === "month" ? addMonths(anchor, -1) : addDays(anchor, view === "day" ? -1 : -7), "yyyy-MM-dd"), next: format(view === "month" ? addMonths(anchor, 1) : addDays(anchor, view === "day" ? 1 : 7), "yyyy-MM-dd") }}
    />
  );
}

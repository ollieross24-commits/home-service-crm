import type { Metadata } from "next";
import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { listJobs } from "@/server/domain/jobs";
import { currentEntry } from "@/server/domain/people";
import { myPayForJobs } from "@/server/domain/payroll";
import { myOnboarding } from "@/server/domain/team/hub";
import { myPerformance } from "@/server/domain/jobs/profit";
import { myRevisits, sendRevisitReminders } from "@/server/domain/canvassing";
import { jobsWeather } from "@/server/domain/weather";
import { startOfWeek } from "date-fns";
import { can } from "@/server/domain/_core/actor";
import { formatInTz, greeting } from "@/lib/dates";
import { quoStatus } from "@/server/integrations/sms/quo-connect";
import { FieldDay } from "./field-day";

export const metadata: Metadata = { title: "My day" };

export default async function FieldPage() {
  const actor = await requirePagePermission([
    "jobs.update_status",
    "jobs.view_assigned",
  ]);
  const now = new TZDate(new Date().getTime(), actor.timezone);
  const startOfToday = new TZDate(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    actor.timezone,
  );
  const [today, upcoming] = await Promise.all([
    listJobs(actor, {
      assigneeId: actor.userId!,
      from: new Date(startOfToday.getTime()),
      to: new Date(addDays(startOfToday, 1).getTime()),
      status: ["scheduled", "rescheduled", "en_route", "started", "completed"],
      pageSize: 50,
    }),
    listJobs(actor, {
      assigneeId: actor.userId!,
      from: new Date(addDays(startOfToday, 1).getTime()),
      to: new Date(addDays(startOfToday, 8).getTime()),
      status: ["scheduled", "rescheduled"],
      pageSize: 50,
    }),
  ]);
  const weekStart = startOfWeek(startOfToday, { weekStartsOn: 1 });
  const tomorrow = new Date(addDays(startOfToday, 1).getTime());
  if (can(actor, "canvassing.view")) await sendRevisitReminders(actor.organizationId).catch(() => 0);
  const [week, onboarding, perf, lastPerf, doors, wx] = await Promise.all([
    listJobs(actor, {
      assigneeId: actor.userId!,
      from: new Date(weekStart.getTime()),
      to: new Date(addDays(startOfToday, 1).getTime()),
      status: ["completed"],
      pageSize: 200,
    }),
    myOnboarding(actor),
    myPerformance(actor, new Date(weekStart.getTime()), tomorrow),
    myPerformance(actor, new Date(addDays(weekStart, -7).getTime()), new Date(weekStart.getTime())),
    myRevisits(actor),
    // Forecasts for the visits still to come and for today in the area. It's extra: without it the page shows as before.
    jobsWeather(
      actor,
      [...today.rows, ...upcoming.rows].filter((j) => j.status !== "completed"),
    ).catch(() => null),
  ]);
  const todayKey = formatInTz(startOfToday, actor.timezone, "yyyy-MM-dd");
  const areaToday = wx?.days[todayKey];
  // Mon–Sun strip: commission per day this week.
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStart, i);
    const key = formatInTz(d, actor.timezone, "yyyy-MM-dd");
    return {
      key,
      label: formatInTz(d, actor.timezone, "EEEEE"),
      name: formatInTz(d, actor.timezone, "EEEE"),
      cents: perf ? perf.jobs.filter((j) => j.day === key).reduce((t, j) => t + j.commissionCents, 0) : 0,
      future: d.getTime() > startOfToday.getTime(),
      today: key === formatInTz(startOfToday, actor.timezone, "yyyy-MM-dd"),
    };
  });
  const ids = [
    ...new Set(
      [...today.rows, ...upcoming.rows, ...week.rows].map((j) => j.id),
    ),
  ];
  const pay = await myPayForJobs(actor, ids);
  const sum = (rows: { id: string }[]) =>
    rows.reduce((t, j) => t + (pay.byJob[j.id]?.cents ?? 0), 0);
  const doneIds = new Set(onboarding.done.map((d) => d.itemId));
  const todo = onboarding.items.filter(
    (i) => i.required && !doneIds.has(i.id),
  ).length;
  // Texting from the business number needs Quo connected and permission to send; otherwise the buttons open the phone's own messages.
  const quo = can(actor, "inbox.send") && (await quoStatus(actor.organizationId)).connected;
  const entry = can(actor, "team.time_clock")
    ? await currentEntry(actor)
    : null;
  const ser = (j: (typeof today.rows)[number]) => ({
    id: j.id,
    number: j.number,
    title: j.title,
    status: j.status,
    startsAt: j.startsAt?.toISOString() ?? null,
    endsAt: j.endsAt?.toISOString() ?? null,
    customerName: j.customerName,
    customerPhone: j.customerPhone,
    address: j.address,
    lat: j.lat,
    lng: j.lng,
    color: j.color,
  });
  return (
    <FieldDay
      company={actor.organizationName}
      techName={actor.userName}
      quo={quo}
      heading={`${greeting(actor.timezone)}, ${actor.userName.split(" ")[0]}`}
      date={formatInTz(new Date(), actor.timezone, "EEEE, MMMM d")}
      tz={actor.timezone}
      showPerformance={can(actor, "payroll.view_own")}
      weather={
        wx?.located
          ? {
              jobs: wx.jobs,
              today: areaToday?.summary
                ? { summary: areaToday.summary, verdict: areaToday.verdict }
                : null,
            }
          : null
      }
      today={today.rows.map(ser)}
      upcoming={upcoming.rows.map(ser)}
      pay={
        Object.keys(pay.byJob).length
          ? {
              byJob: pay.byJob,
              todayCents: sum(today.rows),
              todayEarnedCents: sum(
                today.rows.filter((j) => j.status === "completed"),
              ),
              weekCents: sum(week.rows),
              currency: actor.currency,
            }
          : null
      }
      onboardingTodo={todo}
      doors={doors.map((d) => ({
        id: d.id,
        address: d.address,
        note: d.note,
        at: d.at!.toISOString(),
        when: d.at! < startOfToday ? ("late" as const) : d.at! < tomorrow ? ("today" as const) : ("later" as const),
      }))}
      finished={
        perf
          ? perf.jobs
              .slice(-5)
              .reverse()
              .map((j) => ({ id: j.id, customerName: j.customerName, title: j.title, completedAt: j.completedAt, cents: j.earnedCents, minutes: j.onSite?.minutes ?? null }))
          : []
      }
      week={
        perf
          ? {
              hasRates: perf.hasRates,
              perHourCents: perf.perHourCents,
              lastPerHourCents: lastPerf?.perHourCents ?? null,
              commissionCents: perf.commissionCents,
              onSiteMinutes: perf.onSiteMinutes,
              jobs: perf.jobs.length,
              days,
            }
          : null
      }
      clock={
        can(actor, "team.time_clock")
          ? {
              entry: entry
                ? {
                    clockInAt: entry.clockInAt.toISOString(),
                    breakMinutes: entry.breakMinutes,
                    breakStartedAt: entry.breakStartedAt?.toISOString() ?? null,
                  }
                : null,
            }
          : null
      }
    />
  );
}

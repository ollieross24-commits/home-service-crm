import type { Metadata } from "next";
import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { listJobs } from "@/server/domain/jobs";
import { currentEntry } from "@/server/domain/people";
import { myPayForJobs } from "@/server/domain/payroll";
import { myOnboarding } from "@/server/domain/team/hub";
import { startOfWeek } from "date-fns";
import { can } from "@/server/domain/_core/actor";
import { formatInTz, greeting } from "@/lib/dates";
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
  const [week, onboarding] = await Promise.all([
    listJobs(actor, {
      assigneeId: actor.userId!,
      from: new Date(weekStart.getTime()),
      to: new Date(addDays(startOfToday, 1).getTime()),
      status: ["completed"],
      pageSize: 200,
    }),
    myOnboarding(actor),
  ]);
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
    color: j.color,
  });
  return (
    <FieldDay
      heading={`${greeting(actor.timezone)}, ${actor.userName.split(" ")[0]}`}
      date={formatInTz(new Date(), actor.timezone, "EEEE, MMMM d")}
      tz={actor.timezone}
      showPerformance={can(actor, "payroll.view_own")}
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

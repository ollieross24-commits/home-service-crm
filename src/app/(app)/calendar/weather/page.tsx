import type { Metadata } from "next";
import Link from "next/link";
import { Briefcase, CalendarDays, CloudSun, Route as RouteIcon, ShieldCheck, SlidersHorizontal, Wind } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { weatherBoard, type WxBoardJob, type WxMove, type WxWeekDay } from "@/server/domain/weather";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { WxChip, WxCredit, WxIcon, wxWords } from "@/components/crm/weather";
import { formatInTz, shiftIsoDay, timeRangeInTz, todayIso } from "@/lib/dates";
import { degLabel, isWetKind, mmLabel, WET_MM } from "@/lib/weather";
import { badWeatherPhrase, dayWords, moveNote, rainCheckText, rulesWords } from "@/lib/weather-words";
import { toE164 } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { RainDayJobs, type RainJob, type RainMove } from "./board";

export const metadata: Metadata = { title: "Weather" };

const TILE: Record<string, string> = {
  ok: "border-border bg-surface",
  watch: "border-warning/50 bg-warning-soft/70",
  bad: "border-danger/40 bg-danger-soft/70",
};

/**
 * The rain-day board: the week ahead where the business works, and the booked jobs the weather will probably stop,
 * each with better times nearby. Moving a job here changes only its time; nobody is messaged.
 */
export default async function WeatherPage() {
  const actor = await requirePagePermission("calendar.view");
  const board = await weatherBoard(actor);
  const tz = board.tz;
  const today = todayIso(tz);
  const dayName = (day: string, long = false) =>
    day === today ? "Today" : day === shiftIsoDay(today, 1) ? "Tomorrow" : formatInTz(`${day}T12:00:00Z`, "UTC", long ? "EEE, MMM d" : "EEE");

  const toRain = (j: WxBoardJob): RainJob => {
    const day = formatInTz(j.startsAt, tz, "yyyy-MM-dd");
    const bookedDay = dayWords(day, today, formatInTz(j.startsAt, tz, "EEEE, MMM d"));
    const weather = badWeatherPhrase(j.view);
    const text = (newTime: string | null) => rainCheckText({ firstName: j.firstName, business: board.business, bookedDay, weather, newTime });
    const move = (m: WxMove): RainMove => {
      const time = formatInTz(m.start, tz, "h:mm a");
      const words = dayWords(m.day, today, formatInTz(m.start, tz, "EEEE, MMM d"));
      return {
        start: m.start,
        day: dayName(m.day, true),
        time,
        note: moveNote(m, { day, view: j.view }),
        view: m.view,
        text: text(words === "today" ? `${time} today` : `${words} at ${time}`),
      };
    };
    return {
      id: j.id,
      number: j.number,
      customer: j.customerName,
      when: `${dayName(day, true)} · ${timeRangeInTz(j.startsAt, j.endsAt, tz).replace(/ /g, "\u00a0")}`,
      people: j.people.length ? j.people.join(", ") : null,
      view: j.view,
      start: j.startsAt,
      day,
      phone: toE164(j.customerPhone),
      blocked: j.movable
        ? null
        : j.status === "started" || j.status === "en_route"
          ? "Under way, so it can't be moved from here."
          : "Starts within the hour, so it stays put. Call the customer if it's not going ahead.",
      moves: j.moves.map(move),
      askText: text(null),
    };
  };

  const hasJobs = board.days.some((d) => d.jobs > 0);
  const off = board.rules === null;

  return (
    <>
      <PageHeader
        title="Weather"
        description="The week ahead where you work, and the booked jobs it will probably rain out. Moving jobs here doesn't message customers."
        actions={
          <>
            <Link href="/calendar" className={buttonVariants({ variant: "secondary" })}>
              <CalendarDays /> Calendar
            </Link>
            <Link href="/calendar/route" className={buttonVariants({ variant: "secondary" })}>
              <RouteIcon /> Routes
            </Link>
          </>
        }
      />

      {!board.located ? (
        <Card>
          <EmptyState
            icon={<CloudSun />}
            title="No forecast yet"
            description="Add a customer address with a map pin and the forecast for your area shows up here."
            action={
              <Link href="/customers/new" className={buttonVariants({ size: "sm" })}>
                Add a customer
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="space-y-5">
          <section aria-label="The next 7 days">
            <ol className="grid grid-cols-7 gap-1 sm:gap-2">
              {board.days.map((d) => (
                <DayTile
                  key={d.day}
                  d={d}
                  name={dayName(d.day)}
                  short={d.day === today ? "Today" : formatInTz(`${d.day}T12:00:00Z`, "UTC", "EEE")}
                  date={formatInTz(`${d.day}T12:00:00Z`, "UTC", "MMM d")}
                  off={off}
                />
              ))}
            </ol>
            {board.rules && (
              <p className="mt-2 text-[12.5px] text-muted-foreground">
                Warns at {rulesWords(board.rules)}. Thunderstorms always warn.{" "}
                {can(actor, "settings.manage") && (
                  <Link href="/settings/operations#weather" className="font-medium text-primary underline-offset-4 hover:underline">
                    Change the limits
                  </Link>
                )}
              </p>
            )}
          </section>

          {off ? (
            <Card>
              <EmptyState
                icon={<SlidersHorizontal />}
                title="Weather warnings are off"
                description="Jobs still show their forecast. Turn warnings on to flag rain, wind and cold that will probably stop the work."
                action={
                  can(actor, "settings.manage") ? (
                    <Link href="/settings/operations#weather" className={buttonVariants({ size: "sm", variant: "secondary" })}>
                      Weather settings
                    </Link>
                  ) : undefined
                }
              />
            </Card>
          ) : board.bad.length ? (
            <RainDayJobs jobs={board.bad.map(toRain)} canMove={board.canMove} />
          ) : (
            <Card>
              <EmptyState
                icon={<ShieldCheck />}
                title="Nothing rained out this week"
                description={hasJobs ? "None of your booked jobs in the next 7 days look like they'll be stopped by the weather." : "Nothing is booked in the next 7 days yet. New bookings show their forecast as you pick a time."}
              />
            </Card>
          )}

          {!off && board.watch.length > 0 && (
            <Card>
              <CardHeader title="Keep an eye on" description="Close to your limits. They'll probably go ahead, but check again the day before." />
              <ul className="divide-y divide-border">
                {board.watch.map((j) => (
                  <li key={j.id} className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0">
                      <Link href={`/jobs/${j.id}`} className="font-medium hover:text-primary hover:underline">
                        <span className="text-muted-foreground tabular">#{j.number}</span> {j.customerName}
                      </Link>
                      <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                        {dayName(formatInTz(j.startsAt, tz, "yyyy-MM-dd"), true)} · {timeRangeInTz(j.startsAt, j.endsAt, tz)}
                      </p>
                      <p className="mt-0.5 text-[12.5px] font-medium text-[color:oklch(0.5_0.12_60)] dark:text-warning">{j.view.verdict.reasons.join(" · ")}</p>
                    </div>
                    <WxChip view={j.view} />
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <div className="flex flex-col gap-1 px-1 text-[12.5px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>Customers aren&apos;t messaged when you move jobs here. Appointment reminders, if you&apos;ve turned them on, go out for the new time.</p>
            <WxCredit className="shrink-0" />
          </div>
        </div>
      )}
    </>
  );
}

/** One day of the week strip: sky, high and low, rain or wind, and the jobs booked that day. */
function DayTile({ d, name, short, date, off }: { d: WxWeekDay; name: string; short: string; date: string; off: boolean }) {
  const s = d.summary;
  const level = off ? "ok" : d.verdict.level;
  const wet = s && s.mm >= 0.1 && (isWetKind(s.sky.kind) || s.mm >= WET_MM);
  const windy = s?.wind != null && s.wind >= 25;
  const jobs = `${d.jobs} ${d.jobs === 1 ? "job" : "jobs"}`;
  const risk = !off && d.bad ? `${d.bad} at risk` : null;
  const words = [s ? wxWords({ summary: s, verdict: off ? { level: "ok", reasons: [] } : d.verdict }) : "No forecast", `${jobs} booked`, risk].filter(Boolean).join(". ");
  return (
    <li className="min-w-0">
      <Link
        href={`/calendar?view=day&date=${d.day}`}
        title={words}
        className={cn("flex h-full flex-col items-center rounded-xl border px-0.5 py-2 text-center transition-colors hover:border-border-strong sm:px-2 sm:py-3", TILE[level])}
      >
        <span className="sr-only">
          {name}, {date}. {words}
        </span>
        <span aria-hidden className="flex w-full flex-col items-center">
          <span className="text-[11.5px] font-medium sm:text-[12.5px]">
            <span className="sm:hidden">{short}</span>
            <span className="hidden sm:inline">{name}</span>
          </span>
          <span className="hidden text-[11.5px] text-muted-foreground sm:block">{date}</span>
          {s ? (
            <>
              <WxIcon kind={s.sky.kind} className="my-1.5 size-6 sm:my-2 sm:size-7" />
              <span className="text-[14px] font-semibold leading-tight tabular sm:text-[16px]">{s.hi != null ? degLabel(s.hi) : "–"}</span>
              <span className="text-[11.5px] leading-tight text-muted-foreground tabular sm:text-[12.5px]">{s.lo != null ? degLabel(s.lo) : ""}</span>
              <span className="mt-1 hidden max-w-full truncate px-1 text-[11.5px] text-muted-foreground sm:block">{s.sky.label}</span>
              <span className={cn("mt-1 inline-flex h-4 items-center gap-0.5 whitespace-nowrap text-[11px] leading-4 tabular", wet ? "text-info" : "text-muted-foreground")}>
                {wet ? (
                  mmLabel(s.mm)
                ) : windy ? (
                  <>
                    <Wind className="size-3" />
                    {Math.round(s.wind!)}
                    <span className="hidden sm:inline">km/h</span>
                  </>
                ) : (
                  ""
                )}
              </span>
            </>
          ) : (
            <span className="my-3 text-[11px] text-muted-foreground">No forecast</span>
          )}
          <span className={cn("mt-1 text-[11px] leading-tight tabular sm:text-[12px]", risk ? "font-semibold text-danger" : "text-muted-foreground")}>
            <span className="inline-flex items-center gap-0.5 sm:hidden">
              {d.jobs ? (
                <>
                  <Briefcase className="size-3" /> {risk ? d.bad : d.jobs}
                </>
              ) : (
                "–"
              )}
            </span>
            <span className="hidden sm:inline">{risk ?? (d.jobs ? jobs : "No jobs")}</span>
          </span>
        </span>
      </Link>
    </li>
  );
}

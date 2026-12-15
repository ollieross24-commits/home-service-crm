import Link from "next/link";
import { cache } from "react";
import { AlertTriangle } from "lucide-react";
import { requireActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { weekWeather, type WxWeek } from "@/server/domain/weather";
import { degLabel, mmLabel, type WxDay } from "@/lib/weather";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import { Card, CardHeader } from "@/components/ui/card";
import { WxChip, WxCredit, WxIcon, wxWords } from "@/components/crm/weather";

/** One weather load per dashboard render, shared by every piece that shows it. Weather never breaks the page. */
const loadWeek = cache(async (): Promise<WxWeek | null> => {
  try {
    const week = await weekWeather(await requireActor());
    return week.located ? week : null;
  } catch {
    return null;
  }
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The weather today (or tomorrow, once the working day is over) where the business works. */
export async function TodayWeather() {
  const [week, actor] = await Promise.all([loadWeek(), requireActor()]);
  if (!week) return null;
  const today = week.days[0];
  const day: WxDay | undefined = today?.summary ? today : week.days[1]?.summary ? week.days[1] : undefined;
  if (!day?.summary) return null;
  const s = day.summary;
  const isToday = day === today;
  const atRisk = isToday ? today.bad : 0;
  const now = week.next?.summary.hi;
  const body = (
    <>
      <WxIcon kind={s.sky.kind} className="size-8" />
      {isToday && now != null && (
        <span className="flex flex-col items-center leading-none">
          <span className="text-[22px] font-semibold tracking-tight tabular">{degLabel(now)}</span>
          <span className="mt-0.5 text-[11px] text-muted-foreground">now</span>
        </span>
      )}
      <span className="min-w-0 border-l border-border pl-3 leading-tight">
        <span className="block truncate text-[13.5px] font-medium">
          {isToday ? "Today" : "Tomorrow"}{week.place ? ` in ${week.place}` : ""}: {s.sky.label}
        </span>
        <span className="block truncate text-[12.5px] text-muted-foreground tabular">
          {s.hi != null && `High ${degLabel(s.hi)}`}
          {s.lo != null && ` · Low ${degLabel(s.lo)}`}
          {s.mm >= 0.1 && ` · ${mmLabel(s.mm)}`}
          {s.wind != null && s.wind >= 25 && ` · ${Math.round(s.wind)} km/h`}
        </span>
        {day.verdict.level === "bad" && (
          <span className="mt-0.5 block truncate text-[12.5px] font-medium text-danger">{atRisk ? `${plural(atRisk, "job")} at risk` : "Probably not a work day"}</span>
        )}
      </span>
    </>
  );
  const cls = cn(
    "flex min-w-0 items-center gap-3 rounded-xl border bg-surface px-3.5 py-2.5 shadow-[var(--shadow-sm)] sm:max-w-sm",
    day.verdict.level === "bad" ? "border-danger/40" : day.verdict.level === "watch" ? "border-warning/50" : "border-border",
  );
  const label = `${isToday ? "Today" : "Tomorrow"}: ${wxWords({ summary: s, verdict: day.verdict })}`;
  return can(actor, "calendar.view") ? (
    <Link href="/calendar/weather" className={cn(cls, "transition-colors hover:border-border-strong")} aria-label={label}>
      {body}
    </Link>
  ) : (
    <div className={cls} aria-label={label}>
      {body}
    </div>
  );
}

export type DayCount = { day: string; n: number; v: number };

/** "Next 7 days" with each day's forecast, so a wet day shows before anything gets booked on it. */
export function NextSevenDays({ rows, week, showMoney, canReview }: { rows: DayCount[]; week: WxWeek | null; showMoney: boolean; canReview: boolean }) {
  const wx = new Map((week?.days ?? []).map((d) => [d.day, d]));
  return (
    <Card>
      <CardHeader title="Next 7 days" />
      <ul className="divide-y divide-border">
        {rows.map((b, i) => {
          const d = wx.get(b.day);
          const view = d?.summary ? { summary: d.summary, verdict: d.verdict } : null;
          return (
            <li key={b.day}>
              <Link href={`/calendar?view=day&date=${b.day}`} className="flex items-center gap-3 px-5 py-2 text-[13.5px] hover:bg-surface-2/60">
                <span className={cn("w-[6.5rem] shrink-0", i === 0 && "font-semibold")}>{i === 0 ? "Today" : fmtTz(`${b.day}T12:00:00Z`, "UTC", "EEE, MMM d")}</span>
                {view && <WxChip view={view} />}
                <span className="ml-auto text-right text-muted-foreground">
                  {d && d.bad > 0 ? <span className="font-medium text-danger">{d.bad} at risk · </span> : null}
                  {b.n} job{b.n === 1 ? "" : "s"}
                  {showMoney && b.v > 0 && <span className="ml-2 hidden tabular sm:inline">{formatMoney(b.v, "CAD", { showCents: false })}</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {week && (
        <div className="border-t border-border px-5 py-1.5 text-right">
          <WxCredit />
        </div>
      )}
      {week && week.flagged > 0 && canReview && (
        <Link href="/calendar/weather" className="flex items-center gap-2 rounded-b-lg border-t border-border bg-danger-soft/50 px-5 py-2.5 text-[13.5px] font-medium text-danger hover:bg-danger-soft">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">{plural(week.flagged, "booked job is", "booked jobs are")} in bad weather</span>
          <span className="underline-offset-2 hover:underline">Find new times</span>
        </Link>
      )}
    </Card>
  );
}

/** The weather card, once the forecast is in. */
export async function NextSevenDaysWithWeather(props: { rows: DayCount[]; showMoney: boolean }) {
  const [week, actor] = await Promise.all([loadWeek(), requireActor()]);
  return <NextSevenDays {...props} week={week} canReview={can(actor, "calendar.view")} />;
}

/** A job's forecast in a list. Quiet on phones unless the weather is a problem. */
export async function JobWeather({ id }: { id: string }) {
  const week = await loadWeek();
  const view = week?.jobs[id];
  if (!view) return null;
  return <WxChip view={view} className={view.verdict.level === "ok" ? "hidden sm:inline-flex" : undefined} />;
}

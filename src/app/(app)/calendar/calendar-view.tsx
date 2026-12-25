"use client";
import Link from "next/link";
import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TZDate } from "@date-fns/tz";
import { addDays, format } from "date-fns";
import { AlertTriangle, CalendarPlus, ChevronLeft, ChevronRight, CloudSun, GripVertical, Map as MapIcon, MapPin, Printer, Route as RouteIcon, Search } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Avatar, Alert } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { JobStatusBadge } from "@/components/crm/status";
import { WxBadge, WxChip, WxIcon } from "@/components/crm/weather";
import type { WxView } from "@/lib/weather";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { scheduleJobAction } from "../jobs/actions";
import { ScheduleFields, type Crew, type Member } from "../jobs/schedule-fields";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";

type Job = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  customerName: string;
  address: string | null;
  totalCents: number;
  assignees: { id: string; name: string }[];
  color: string | null;
  crewId: string | null;
};

type Props = {
  view: "day" | "week" | "month" | "revenue";
  /** False when the URL didn't name a view, so phones can open on one day instead of the week. */
  viewChosen: boolean;
  /** First day of the anchor's week, for the phone's week strip. */
  weekFrom: string;
  anchor: string;
  from: string;
  dayCount: number;
  today: string;
  tz: string;
  scheduled: Job[];
  unscheduled: Job[];
  members: Member[];
  crews: Crew[];
  interval: number;
  dayStartHour: number;
  dayEndHour: number;
  holidays: { date: string; name: string }[];
  canSchedule: boolean;
  canCreate: boolean;
  showMoney: boolean;
  nav: { prev: string; next: string };
  /** Forecasts by job id and by day (YYYY-MM-DD) for the next week or so. Null when there's no forecast where the business works. */
  weather: { jobs: Record<string, WxView>; days: Record<string, WxView> } | null;
};

/** The forecast for a booked job, unless it's done. */
const jobWx = (p: Pick<Props, "weather">, j: Job) => (j.status === "completed" ? undefined : p.weather?.jobs[j.id]);
const WATCH_TEXT = "text-warning-text";

const SLOT_PX = 22; // per 30 minutes

/** The grid holds the whole day; it opens scrolled to just before opening time, and you can scroll to any hour. */
const scrollToHour = (hour: number) => (el: HTMLDivElement | null) => {
  if (!el || el.dataset.scrolled) return;
  el.scrollTop = hour * 2 * SLOT_PX;
  el.dataset.scrolled = "1";
};

function localDay(iso: string, tz: string) {
  return format(new TZDate(new Date(iso).getTime(), tz), "yyyy-MM-dd");
}
function localMinutes(iso: string, tz: string) {
  const d = new TZDate(new Date(iso).getTime(), tz);
  return d.getHours() * 60 + d.getMinutes();
}
function dayList(from: string, n: number) {
  const base = new Date(`${from}T12:00:00Z`);
  return Array.from({ length: n }, (_, i) => format(addDays(base, i), "yyyy-MM-dd"));
}
function isoAt(day: string, minutes: number, tz: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(new TZDate(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0, tz).getTime()).toISOString();
}
const statusTone: Record<string, string> = {
  completed: "opacity-60",
  started: "ring-2 ring-warning",
  en_route: "ring-2 ring-info",
};

/** Greedy column layout for overlapping events in one column. */
function layout(events: { id: string; s: number; e: number }[]) {
  const sorted = [...events].sort((a, b) => a.s - b.s || b.e - a.e);
  const cols: { e: number }[] = [];
  const pos: Record<string, { col: number; cols: number }> = {};
  const groups: string[][] = [];
  let group: string[] = [];
  let groupEnd = -1;
  for (const ev of sorted) {
    if (ev.s >= groupEnd && group.length) {
      groups.push(group);
      group = [];
      cols.length = 0;
    }
    let c = cols.findIndex((x) => x.e <= ev.s);
    if (c === -1) {
      c = cols.length;
      cols.push({ e: ev.e });
    } else cols[c].e = ev.e;
    pos[ev.id] = { col: c, cols: 0 };
    group.push(ev.id);
    groupEnd = Math.max(groupEnd, ev.e);
  }
  if (group.length) groups.push(group);
  for (const g of groups) {
    const n = Math.max(...g.map((id) => pos[id].col)) + 1;
    g.forEach((id) => (pos[id].cols = n));
  }
  return pos;
}

export function CalendarView(p: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const [person, setPerson] = useState("");
  const [moveJob, setMoveJob] = useState<Job | null>(null);
  const [optimistic, applyMove] = useOptimistic(p.scheduled, (state, m: { id: string; startsAt: string; endsAt: string; assignees?: { id: string; name: string }[] }) => {
    const existing = state.find((j) => j.id === m.id) ?? p.unscheduled.find((j) => j.id === m.id);
    if (!existing) return state;
    const moved = { ...existing, startsAt: m.startsAt, endsAt: m.endsAt, status: "scheduled", assignees: m.assignees ?? existing.assignees };
    return [...state.filter((j) => j.id !== m.id), moved];
  });
  const [unsched, removeUnsched] = useOptimistic(p.unscheduled, (state, id: string) => state.filter((j) => j.id !== id));

  const holidayMap = useMemo(() => new Map(p.holidays.map((h) => [h.date, h.name])), [p.holidays]);
  const days = dayList(p.from, p.dayCount);
  const filter = (j: Job) =>
    (!q || `${j.customerName} ${j.title ?? ""} ${j.address ?? ""} ${j.number}`.toLowerCase().includes(q.toLowerCase())) && (!person || j.assignees.some((a) => a.id === person) || (person === "none" && j.assignees.length === 0));
  const jobs = optimistic.filter(filter);

  const drop = (jobId: string, day: string, minutes: number | null, assigneeId?: string | null) => {
    if (!p.canSchedule) return;
    const job = optimistic.find((j) => j.id === jobId) ?? p.unscheduled.find((j) => j.id === jobId);
    if (!job) return;
    const dur = job.startsAt && job.endsAt ? (new Date(job.endsAt).getTime() - new Date(job.startsAt).getTime()) / 60000 : 120;
    const mins = minutes ?? (job.startsAt ? localMinutes(job.startsAt, p.tz) : p.dayStartHour * 60 + 60);
    const startsAt = isoAt(day, mins, p.tz);
    const endsAt = new Date(new Date(startsAt).getTime() + dur * 60000).toISOString();
    let assigneeIds = job.assignees.map((a) => a.id);
    let assignees = job.assignees;
    if (assigneeId !== undefined) {
      assigneeIds = assigneeId ? [assigneeId] : [];
      const m = p.members.find((x) => x.userId === assigneeId);
      assignees = m ? [{ id: m.userId, name: m.name }] : [];
    }
    start(async () => {
      applyMove({ id: jobId, startsAt, endsAt, assignees });
      if (!job.startsAt) removeUnsched(jobId);
      const r = await scheduleJobAction({ id: jobId, startsAt, durationMinutes: dur, assigneeIds, crewId: assigneeId !== undefined ? null : job.crewId, override: false });
      if (!r.ok) {
        toast.error(r.message ?? "Couldn't move the job", {
          action: /book anyway/i.test(r.message ?? "")
            ? {
                label: "Book anyway",
                onClick: () =>
                  start(async () => {
                    const r2 = await scheduleJobAction({ id: jobId, startsAt, durationMinutes: dur, assigneeIds, crewId: job.crewId, override: true });
                    if (!r2.ok) toast.error(r2.message);
                    router.refresh();
                  }),
              }
            : undefined,
        });
      } else toast.success(`Job #${job.number} moved to ${format(new TZDate(new Date(startsAt).getTime(), p.tz), "EEE MMM d, h:mm a")}`);
      router.refresh();
    });
  };

  const viewHref = (view: string, date = p.anchor) => `/calendar?view=${view}&date=${date}`;
  // A week of columns doesn't fit a phone. With no view in the URL, phones open on today's list instead.
  useEffect(() => {
    if (!p.viewChosen && window.matchMedia("(max-width: 639px)").matches) router.replace(`/calendar?view=day&date=${p.anchor}`);
  }, [p.viewChosen, p.anchor, router]);
  const title =
    p.view === "day"
      ? format(new Date(`${p.anchor}T12:00:00Z`), "EEEE, MMMM d, yyyy")
      : p.view === "month"
        ? format(new Date(`${p.anchor}T12:00:00Z`), "MMMM yyyy")
        : `${format(new Date(`${days[0]}T12:00:00Z`), "MMM d")} – ${format(new Date(`${days[days.length - 1]}T12:00:00Z`), "MMM d, yyyy")}`;

  const dayJobs = (d: string) => jobs.filter((j) => j.startsAt && localDay(j.startsAt, p.tz) === d).sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));
  const routeUrl = (d: string) => {
    const stops = dayJobs(d).map((j) => j.address).filter(Boolean) as string[];
    if (!stops.length) return null;
    const dest = encodeURIComponent(stops[stops.length - 1]);
    const way = stops.slice(0, -1).map(encodeURIComponent).join("|");
    return `https://www.google.com/maps/dir/?api=1&destination=${dest}${way ? `&waypoints=${way}` : ""}&travelmode=driving`;
  };
  // Booked jobs on screen that the weather will probably stop.
  const rainedOut = p.view === "revenue" ? 0 : (p.view === "day" ? dayJobs(p.anchor) : jobs).filter((j) => jobWx(p, j)?.verdict.level === "bad").length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Link href={viewHref(p.view, p.nav.prev)} className={buttonVariants({ variant: "secondary", size: "icon" })} aria-label="Previous">
            <ChevronLeft />
          </Link>
          <Link href={viewHref(p.view, p.today)} className={buttonVariants({ variant: "secondary" })}>
            Today
          </Link>
          <Link href={viewHref(p.view, p.nav.next)} className={buttonVariants({ variant: "secondary", size: "icon" })} aria-label="Next">
            <ChevronRight />
          </Link>
        </div>
        <h1 className="mr-auto text-heading font-semibold tracking-tight">
          {p.view === "day" ? (
            <>
              <span className="sm:hidden">{format(new Date(`${p.anchor}T12:00:00Z`), "EEE, MMM d")}</span>
              <span className="hidden sm:inline">{title}</span>
            </>
          ) : (
            title
          )}
        </h1>
        {p.weather && (
          <Link href="/calendar/weather" aria-label="Weather" className={cn(buttonVariants({ variant: "secondary" }), "max-sm:w-9 max-sm:px-0")}>
            <CloudSun /> <span className="hidden sm:inline">Weather</span>
          </Link>
        )}
        <div className="relative hidden sm:block">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter jobs" className="w-44 pl-8" aria-label="Filter jobs" />
        </div>
        <select value={person} onChange={(e) => setPerson(e.target.value)} className="hidden h-9 rounded-md border border-border-strong bg-surface px-2 text-body sm:block" aria-label="Filter by person">
          <option value="">Everyone</option>
          <option value="none">Unassigned</option>
          {p.members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </select>
        <div className="flex w-full gap-1 rounded-md bg-surface-2 p-1 sm:w-auto">
          {(["day", "week", "month", "revenue"] as const).map((v) => (
            <Link key={v} href={viewHref(v)} className={cn("flex-1 rounded px-2.5 py-1 text-center text-small font-medium capitalize sm:flex-none", p.view === v ? "bg-surface shadow-sm" : "text-muted-foreground")}>
              {v === "day" ? (
                <>
                  Day<span className="hidden sm:inline"> / crew</span>
                </>
              ) : (
                v
              )}
            </Link>
          ))}
        </div>
      </div>

      {rainedOut > 0 && (
        <Link href="/calendar/weather" className="flex items-center gap-2 rounded-lg border border-danger/25 bg-danger-soft/60 px-4 py-2.5 text-body font-medium text-danger hover:bg-danger-soft">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">
            {rainedOut === 1 ? "1 booked job is" : `${rainedOut} booked jobs are`} in bad weather{p.view === "day" ? " this day" : ""}
          </span>
          <span className="shrink-0 underline-offset-2 hover:underline">Find new times</span>
        </Link>
      )}

      <div className="flex flex-col gap-4 xl:flex-row">
        <div className="min-w-0 flex-1">
          {p.view === "week" && <WeekGrid {...p} days={days} jobs={jobs} holidayMap={holidayMap} onDrop={drop} onPick={setMoveJob} routeUrl={routeUrl} />}
          {p.view === "day" && (
            <>
              <PhoneDay {...p} week={dayList(p.weekFrom, 7)} jobsFor={dayJobs} holiday={holidayMap.get(p.anchor)} routeUrl={routeUrl(p.anchor)} href={(d) => viewHref("day", d)} />
              <div className="hidden sm:block">
                <DayGrid {...p} day={p.anchor} jobs={dayJobs(p.anchor)} holiday={holidayMap.get(p.anchor)} onDrop={drop} onPick={setMoveJob} routeUrl={routeUrl(p.anchor)} />
              </div>
            </>
          )}
          {p.view === "month" && <MonthGrid {...p} days={days} jobsFor={dayJobs} holidayMap={holidayMap} onDrop={drop} />}
          {p.view === "revenue" && <RevenueView {...p} days={days} jobsFor={dayJobs} />}
        </div>
        <aside className="w-full shrink-0 xl:w-72">
          <Card>
            <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
              <p className="text-body font-semibold">Unscheduled · {unsched.length}</p>
              {p.canCreate && (
                <Link href="/jobs/new" className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="New job">
                  <CalendarPlus />
                </Link>
              )}
            </div>
            <ul className="max-h-[60vh] space-y-1.5 overflow-y-auto p-2">
              {unsched.length === 0 && <li className="px-2 py-6 text-center text-small text-muted-foreground">Nothing waiting to be scheduled.</li>}
              {unsched.filter(filter).map((j) => (
                <li
                  key={j.id}
                  draggable={p.canSchedule}
                  onDragStart={(e) => e.dataTransfer.setData("text/job", j.id)}
                  className="group flex cursor-grab items-start gap-1.5 rounded-md border border-border bg-surface p-2 text-small shadow-sm"
                >
                  <GripVertical className="mt-0.5 size-3.5 shrink-0 text-subtle-foreground" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/jobs/${j.id}`} className="flex items-center gap-1.5 font-medium hover:underline">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: j.color ?? "var(--primary)" }} aria-hidden />
                      <span className="truncate">{j.customerName}</span>
                    </Link>
                    <p className="truncate text-muted-foreground">{j.title}</p>
                    {p.showMoney && <p className="tabular text-muted-foreground">{formatMoney(j.totalCents)}</p>}
                  </div>
                  {p.canSchedule && (
                    <button type="button" className="text-caption text-primary hover:underline" onClick={() => setMoveJob(j)}>
                      Book
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {p.canSchedule && <p className="border-t border-border px-3 py-2 text-caption text-subtle-foreground">Drag a job onto the calendar, or tap Book.</p>}
          </Card>
        </aside>
      </div>
      {pending && <span className="sr-only" aria-live="polite">Saving…</span>}
      {moveJob && <MoveDialog job={moveJob} {...p} onClose={() => setMoveJob(null)} />}
    </div>
  );
}

function JobBlock({
  job,
  tz,
  showMoney,
  compact,
  onPick,
  canSchedule,
  wx,
}: {
  job: Job;
  tz: string;
  showMoney: boolean;
  compact?: boolean;
  onPick?: (j: Job) => void;
  canSchedule: boolean;
  wx?: WxView;
}) {
  return (
    <div
      draggable={canSchedule && !["completed", "started", "en_route"].includes(job.status)}
      onDragStart={(e) => e.dataTransfer.setData("text/job", job.id)}
      className={cn("relative h-full overflow-hidden rounded-md border border-black/5 px-1.5 py-1 text-caption leading-tight text-white shadow-sm", statusTone[job.status])}
      style={{ background: job.color ? `color-mix(in oklab, ${job.color} 84%, black)` : "oklch(0.47 0.09 205)" }}
    >
      {wx && <WxBadge view={wx} className="absolute top-0.5 right-0.5" />}
      <Link href={`/jobs/${job.id}`} className={cn("block font-semibold hover:underline", wx && "pr-4")} onClick={(e) => e.stopPropagation()}>
        {format(new TZDate(new Date(job.startsAt!).getTime(), tz), "h:mm")} {job.customerName}
      </Link>
      {!compact && (
        <>
          <p className="truncate opacity-90">{job.title}</p>
          <p className="truncate opacity-80">{job.assignees.map((a) => a.name.split(" ")[0]).join(", ") || "Unassigned"}</p>
          {showMoney && <p className="tabular opacity-90">{formatMoney(job.totalCents, "CAD", { showCents: false })}</p>}
        </>
      )}
      {onPick && canSchedule && (
        <button type="button" onClick={() => onPick(job)} className="sr-only focus:not-sr-only focus:underline">
          Move
        </button>
      )}
    </div>
  );
}

function TimeColumn({ start, end }: { start: number; end: number }) {
  return (
    <div className="w-12 shrink-0 select-none">
      {Array.from({ length: end - start }, (_, i) => (
        <div key={i} style={{ height: SLOT_PX * 2 }} className="-translate-y-2 pr-1 text-right text-micro text-subtle-foreground">
          {format(new Date(2000, 0, 1, start + i), "h a")}
        </div>
      ))}
    </div>
  );
}

function SlotColumn({
  day,
  start,
  end,
  interval,
  jobs,
  tz,
  showMoney,
  closed,
  onDrop,
  onPick,
  canSchedule,
  assigneeId,
  weather,
}: {
  day: string;
  start: number;
  end: number;
  interval: number;
  jobs: Job[];
  tz: string;
  showMoney: boolean;
  closed?: string;
  onDrop: (jobId: string, day: string, minutes: number | null, assigneeId?: string | null) => void;
  onPick: (j: Job) => void;
  canSchedule: boolean;
  assigneeId?: string | null;
  /** Forecasts by job id. */
  weather?: Props["weather"];
}) {
  const [over, setOver] = useState<number | null>(null);
  const slots = ((end - start) * 60) / 30;
  const pos = layout(jobs.map((j) => ({ id: j.id, s: localMinutes(j.startsAt!, tz), e: localMinutes(j.startsAt!, tz) + (new Date(j.endsAt!).getTime() - new Date(j.startsAt!).getTime()) / 60000 })));
  return (
    <div className={cn("relative flex-1 border-l border-border", closed && "bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,var(--surface-2)_6px,var(--surface-2)_12px)]")} style={{ height: slots * SLOT_PX }}>
      {Array.from({ length: slots }, (_, i) => {
        const minutes = start * 60 + i * 30;
        return (
          <div
            key={i}
            className={cn("border-b border-border/50", i % 2 === 1 && "border-border", over === i && "bg-primary-soft")}
            style={{ height: SLOT_PX }}
            onDragOver={(e) => {
              if (!canSchedule) return;
              e.preventDefault();
              setOver(i);
            }}
            onDragLeave={() => setOver((o) => (o === i ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = e.dataTransfer.getData("text/job");
              if (id) onDrop(id, day, minutes - (minutes % interval), assigneeId);
            }}
          />
        );
      })}
      {jobs.map((j) => {
        const s = localMinutes(j.startsAt!, tz);
        const dur = (new Date(j.endsAt!).getTime() - new Date(j.startsAt!).getTime()) / 60000;
        const top = ((s - start * 60) / 30) * SLOT_PX;
        const h = Math.max(SLOT_PX, (dur / 30) * SLOT_PX - 2);
        const { col, cols } = pos[j.id];
        return (
          <div key={j.id} className="absolute px-0.5" style={{ top, height: h, left: `${(col / cols) * 100}%`, width: `${100 / cols}%` }}>
            <JobBlock job={j} tz={tz} showMoney={showMoney} compact={h < SLOT_PX * 2} onPick={onPick} canSchedule={canSchedule} wx={jobWx({ weather: weather ?? null }, j)} />
          </div>
        );
      })}
    </div>
  );
}

function WeekGrid(
  p: Props & {
    days: string[];
    jobs: Job[];
    holidayMap: Map<string, string>;
    onDrop: (jobId: string, day: string, minutes: number | null, assigneeId?: string | null) => void;
    onPick: (j: Job) => void;
    routeUrl: (d: string) => string | null;
  },
) {
  const today = p.today;
  return (
    <Card className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="sticky top-0 z-10 flex border-b border-border bg-surface">
          <div className="w-12 shrink-0" />
          {p.days.map((d) => {
            const dj = p.jobs.filter((j) => localDay(j.startsAt!, p.tz) === d);
            const total = dj.reduce((s, j) => s + j.totalCents, 0);
            const route = p.routeUrl(d);
            return (
              <div key={d} className={cn("flex-1 border-l border-border px-2 py-1.5", d === today && "bg-primary-soft/50")}>
                <Link href={`/calendar?view=day&date=${d}`} className="block text-small font-semibold hover:underline">
                  {format(new Date(`${d}T12:00:00Z`), "EEE d")}
                </Link>
                <p className="flex items-center gap-1.5 text-micro text-muted-foreground">
                  {p.holidayMap.get(d) ? <span className="text-warning-text">{p.holidayMap.get(d)}</span> : `${dj.length} job${dj.length === 1 ? "" : "s"}`}
                  {p.showMoney && total > 0 && <span className="tabular">· {formatMoney(total, "CAD", { showCents: false })}</span>}
                  {route && (
                    <a href={route} target="_blank" rel="noreferrer" aria-label={`Open ${format(new Date(`${d}T12:00:00Z`), "EEE, MMM d")} route in Google Maps`} className="ml-auto text-primary">
                      <MapIcon className="size-3.5" />
                    </a>
                  )}
                </p>
                {p.weather?.days[d] && <WxChip view={p.weather.days[d]} small className="mt-1" />}
              </div>
            );
          })}
        </div>
        <div ref={scrollToHour(p.dayStartHour)} className="flex max-h-[70vh] overflow-y-auto pt-2">
          <TimeColumn start={0} end={24} />
          {p.days.map((d) => (
            <SlotColumn
              key={d}
              day={d}
              start={0}
              end={24}
              interval={p.interval}
              jobs={p.jobs.filter((j) => localDay(j.startsAt!, p.tz) === d)}
              tz={p.tz}
              showMoney={p.showMoney}
              closed={p.holidayMap.get(d)}
              onDrop={p.onDrop}
              onPick={p.onPick}
              canSchedule={p.canSchedule}
              weather={p.weather}
            />
          ))}
        </div>
      </div>
    </Card>
  );
}

/**
 * Phones: the week as a strip of seven days (a dot where there's work), then the picked day as a plain list in time
 * order. Tap a day to switch; tap a job to open it.
 */
function PhoneDay(p: Props & { week: string[]; jobsFor: (d: string) => Job[]; holiday?: string; routeUrl: string | null; href: (d: string) => string }) {
  const jobs = p.jobsFor(p.anchor);
  const total = jobs.reduce((s, j) => s + j.totalCents, 0);
  const time = (iso: string) => format(new TZDate(new Date(iso).getTime(), p.tz), "h:mm a");
  return (
    <div className="space-y-4 sm:hidden">
      <nav aria-label="Days this week" className="grid grid-cols-7 gap-1">
        {p.week.map((d) => {
          const date = new Date(`${d}T12:00:00Z`);
          const on = d === p.anchor;
          const busy = p.jobsFor(d).length > 0;
          const wx = p.weather?.days[d];
          const level = wx?.verdict.level;
          return (
            <Link
              key={d}
              href={p.href(d)}
              aria-current={on ? "date" : undefined}
              aria-label={`${format(date, "EEEE, MMMM d")}${level === "bad" ? ", bad weather" : level === "watch" ? ", weather to watch" : ""}`}
              className={cn("flex flex-col items-center gap-1 rounded-2xl py-2 transition-colors", on ? "bg-primary text-primary-foreground" : "hover:bg-surface-2")}
            >
              <span className={cn("text-caption font-medium", on ? "opacity-90" : "text-muted-foreground")}>{format(date, "EEEEE")}</span>
              <span className={cn("text-title font-semibold tabular", !on && d === p.today && "text-primary")}>{format(date, "d")}</span>
              {wx ? (
                <WxIcon kind={wx.summary.sky.kind} plain={on || level !== "ok"} className={cn("size-3.5", !on && level === "bad" && "text-danger", !on && level === "watch" && WATCH_TEXT)} />
              ) : (
                <span className="size-3.5" aria-hidden />
              )}
              <span className={cn("size-1.5 rounded-full", busy ? (on ? "bg-primary-foreground" : "bg-primary") : "bg-transparent")} aria-hidden />
            </Link>
          );
        })}
      </nav>
      {p.holiday && <Alert tone="warning">Closed: {p.holiday}</Alert>}
      <div className="flex items-center justify-between gap-3 text-small text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">
            {jobs.length === 1 ? "1 job" : `${jobs.length} jobs`}
            {p.showMoney && jobs.length > 0 && `, ${formatMoney(total, "CAD", { showCents: false })}`}
          </span>
          {p.weather?.days[p.anchor] && <WxChip view={p.weather.days[p.anchor]} small />}
        </span>
        <span className="flex items-center gap-4">
          {jobs.length > 0 && (
            <Link href={`/calendar/route?date=${p.anchor}`} className="inline-flex items-center gap-1 font-medium text-primary">
              <RouteIcon className="size-4" aria-hidden /> Plan route
            </Link>
          )}
          {p.routeUrl && (
            <a href={p.routeUrl} target="_blank" rel="noreferrer" title="Open the day's stops in Google Maps" className="inline-flex items-center gap-1 font-medium text-primary">
              <MapIcon className="size-4" aria-hidden /> Maps
            </a>
          )}
        </span>
      </div>
      {jobs.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-4 py-10 text-center">
          <p className="text-body text-muted-foreground">Nothing booked this day.</p>
          {p.canCreate && (
            <Link href="/jobs/new" className={buttonVariants({ size: "sm" })}>
              <CalendarPlus /> New job
            </Link>
          )}
        </Card>
      ) : (
        <ol className="space-y-2">
          {jobs.map((j) => {
            const wx = jobWx(p, j);
            return (
              <li key={j.id}>
                <Link href={`/jobs/${j.id}`} className={cn("flex gap-3 rounded-2xl border border-border bg-surface p-3 active:bg-surface-2", j.status === "completed" && "opacity-60")}>
                  <div className="w-[58px] shrink-0 pt-0.5 text-small leading-tight">
                    <p className="font-semibold tabular">{time(j.startsAt!)}</p>
                    {j.endsAt && <p className="tabular text-muted-foreground">{time(j.endsAt)}</p>}
                  </div>
                  <span className="w-1 shrink-0 rounded-full" style={{ background: j.color ?? "var(--primary)" }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-lead font-semibold">{j.customerName}</p>
                      {p.showMoney && <p className="shrink-0 text-small tabular text-muted-foreground">{formatMoney(j.totalCents, "CAD", { showCents: false })}</p>}
                    </div>
                    {j.title && <p className="truncate text-body">{j.title}</p>}
                    {j.address && (
                      <p className="mt-0.5 flex items-center gap-1 truncate text-small text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" aria-hidden />
                        <span className="truncate">{j.address}</span>
                      </p>
                    )}
                    {wx && wx.verdict.level !== "ok" && (
                      <p aria-hidden className={cn("mt-0.5 text-small font-medium", wx.verdict.level === "bad" ? "text-danger" : WATCH_TEXT)}>
                        {wx.verdict.reasons.join(" · ")}
                      </p>
                    )}
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="truncate text-small text-muted-foreground">{j.assignees.map((a) => a.name.split(" ")[0]).join(", ") || "Unassigned"}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {wx && <WxChip view={wx} small />}
                        <JobStatusBadge status={j.status} />
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function DayGrid(
  p: Props & {
    day: string;
    jobs: Job[];
    holiday?: string;
    onDrop: (jobId: string, day: string, minutes: number | null, assigneeId?: string | null) => void;
    onPick: (j: Job) => void;
    routeUrl: string | null;
  },
) {
  // Someone no longer on the team can still be on a job that day: they get a column too, so the job doesn't vanish.
  const former = new Map<string, string>();
  for (const j of p.jobs) for (const a of j.assignees) if (!p.members.some((m) => m.userId === a.id)) former.set(a.id, a.name);
  const columns = [
    ...p.members.map((m) => ({ id: m.userId as string | null, name: m.name, color: m.color, former: false })),
    ...[...former].map(([id, name]) => ({ id: id as string | null, name, color: null, former: true })),
    { id: null, name: "Unassigned", color: null, former: false },
  ];
  const total = p.jobs.reduce((s, j) => s + j.totalCents, 0);
  return (
    <div className="space-y-3">
      {p.holiday && <Alert tone="warning">Closed: {p.holiday}</Alert>}
      <div className="flex flex-wrap items-center gap-3 text-small text-muted-foreground">
        <span>
          {p.jobs.length} jobs{p.showMoney && ` · ${formatMoney(total)} booked`}
        </span>
        {p.weather?.days[p.day] && <WxChip view={p.weather.days[p.day]} label />}
        {p.routeUrl && (
          <a href={p.routeUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <MapIcon /> Open route in Google Maps
          </a>
        )}
        {p.jobs.length > 0 && (
          <Link href={`/calendar/route?date=${p.day}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <RouteIcon /> Plan route
          </Link>
        )}
        <a href={`/print/day?date=${p.day}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "sm" })}>
          <Printer /> Print job sheets
        </a>
      </div>
      <Card className="overflow-x-auto">
        <div style={{ minWidth: 120 + columns.length * 150 }}>
          <div className="sticky top-0 z-10 flex border-b border-border bg-surface">
            <div className="w-12 shrink-0" />
            {columns.map((c) => {
              const cj = p.jobs.filter((j) => (c.id ? j.assignees.some((a) => a.id === c.id) : j.assignees.length === 0));
              return (
                <div key={c.id ?? "none"} className="flex flex-1 items-center gap-1.5 border-l border-border px-2 py-2 text-small font-semibold">
                  {c.id && <Avatar name={c.name} color={c.color} size={20} />} <span className="truncate">{c.name}</span>
                  {c.former && <span className="shrink-0 font-normal text-muted-foreground">Deactivated</span>}
                  <span className="ml-auto font-normal text-muted-foreground">{cj.length}</span>
                </div>
              );
            })}
          </div>
          <div ref={scrollToHour(p.dayStartHour)} className="flex max-h-[70vh] overflow-y-auto pt-2">
            <TimeColumn start={0} end={24} />
            {columns.map((c) => (
              <SlotColumn
                key={c.id ?? "none"}
                day={p.day}
                start={0}
                end={24}
                interval={p.interval}
                jobs={p.jobs.filter((j) => (c.id ? j.assignees.some((a) => a.id === c.id) : j.assignees.length === 0))}
                tz={p.tz}
                showMoney={p.showMoney}
                closed={p.holiday}
                onDrop={p.onDrop}
                onPick={p.onPick}
                canSchedule={p.canSchedule}
                // A drop on a former teammate's column changes the time only, never hands them the job.
                assigneeId={c.former ? undefined : c.id}
                weather={p.weather}
              />
            ))}
          </div>
        </div>
      </Card>
      <p className="text-caption text-subtle-foreground">Drop a job in someone&apos;s column to assign it to them at that time. Driving distance tracking needs Google Maps to be connected.</p>
    </div>
  );
}

function MonthGrid(p: Props & { days: string[]; jobsFor: (d: string) => Job[]; holidayMap: Map<string, string>; onDrop: (jobId: string, day: string, minutes: number | null) => void }) {
  const month = p.anchor.slice(0, 7);
  const today = p.today;
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-7 border-b border-border bg-surface-2/60 text-center text-caption font-medium text-muted-foreground">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="py-1.5">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {p.days.map((d) => {
          const js = p.jobsFor(d);
          const total = js.reduce((s, j) => s + j.totalCents, 0);
          return (
            <div
              key={d}
              onDragOver={(e) => p.canSchedule && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/job");
                if (id) p.onDrop(id, d, null);
              }}
              className={cn("min-h-28 border-b border-r border-border p-1.5", d.slice(0, 7) !== month && "bg-surface-2/40 text-muted-foreground", d === today && "bg-primary-soft/40")}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Link href={`/calendar?view=day&date=${d}`} className="text-caption font-semibold hover:underline">
                    {Number(d.slice(8))}
                  </Link>
                  {p.weather?.days[d] && <WxBadge view={p.weather.days[d]} />}
                </span>
                {p.showMoney && total > 0 && <span className="text-micro tabular text-muted-foreground">{formatMoney(total, "CAD", { compact: true })}</span>}
              </div>
              {p.holidayMap.get(d) && <p className="truncate text-micro text-warning-text">{p.holidayMap.get(d)}</p>}
              <ul className="space-y-0.5">
                {js.slice(0, 4).map((j) => (
                  <li key={j.id} draggable={p.canSchedule} onDragStart={(e) => e.dataTransfer.setData("text/job", j.id)}>
                    <Link href={`/jobs/${j.id}`} className="flex items-center gap-1 truncate rounded px-1 text-micro hover:bg-surface-2">
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: j.color ?? "var(--primary)" }} />
                      {format(new TZDate(new Date(j.startsAt!).getTime(), p.tz), "h:mma").toLowerCase()} {j.customerName}
                    </Link>
                  </li>
                ))}
                {js.length > 4 && (
                  <li>
                    <Link href={`/calendar?view=day&date=${d}`} className="px-1 text-micro text-primary">
                      +{js.length - 4} more
                    </Link>
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function RevenueView(p: Props & { days: string[]; jobsFor: (d: string) => Job[] }) {
  if (!p.showMoney) return <Alert tone="info">You don&apos;t have access to job prices.</Alert>;
  const rows = p.days.map((d) => {
    const js = p.jobsFor(d);
    return {
      d,
      count: js.length,
      booked: js.filter((j) => j.status !== "completed").reduce((s, j) => s + j.totalCents, 0),
      completed: js.filter((j) => j.status === "completed").reduce((s, j) => s + j.totalCents, 0),
    };
  });
  const max = Math.max(1, ...rows.map((r) => r.booked + r.completed));
  const tot = rows.reduce((a, r) => ({ booked: a.booked + r.booked, completed: a.completed + r.completed, count: a.count + r.count }), { booked: 0, completed: 0, count: 0 });
  return (
    <Card className="p-4">
      <div className="mb-4 flex flex-wrap gap-6 text-small">
        <div>
          <p className="text-muted-foreground">Completed</p>
          <p className="text-heading font-semibold tabular">{formatMoney(tot.completed)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Still to do</p>
          <p className="text-heading font-semibold tabular">{formatMoney(tot.booked)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Jobs</p>
          <p className="text-heading font-semibold tabular">{tot.count}</p>
        </div>
        <p className="ml-auto self-end text-caption text-subtle-foreground">Job totals incl. tax, by scheduled day</p>
      </div>
      <div className="flex h-56 items-end gap-2">
        {rows.map((r) => (
          <div key={r.d} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex w-full max-w-12 flex-col justify-end" style={{ height: 180 }} title={`${formatMoney(r.completed)} completed, ${formatMoney(r.booked)} scheduled`}>
              <div className="w-full rounded-t bg-primary/35" style={{ height: `${(r.booked / max) * 100}%` }} />
              <div className={cn("w-full bg-primary", r.booked === 0 && "rounded-t")} style={{ height: `${(r.completed / max) * 100}%` }} />
            </div>
            <span className="text-micro text-muted-foreground">{format(new Date(`${r.d}T12:00:00Z`), p.days.length > 7 ? "d" : "EEE d")}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-caption text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary" /> Completed
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary/35" /> Scheduled
        </span>
      </div>
    </Card>
  );
}

function MoveDialog({ job, members, crews, tz, interval, onClose }: Props & { job: Job; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const dur = job.startsAt && job.endsAt ? (new Date(job.endsAt).getTime() - new Date(job.startsAt).getTime()) / 60000 : 120;
  const [v, setV] = useState({ local: job.startsAt ? isoToLocalInput(job.startsAt, tz) : "", duration: dur, assigneeIds: job.assignees.map((a) => a.id), crewId: job.crewId });
  const [err, setErr] = useState<string | null>(null);
  const save = (override: boolean) =>
    start(async () => {
      const iso = localInputToIso(v.local, tz);
      if (!iso) return setErr("Choose a start time");
      const r = await scheduleJobAction({ id: job.id, startsAt: iso, durationMinutes: v.duration, assigneeIds: v.assigneeIds, crewId: v.crewId, override });
      if (!r.ok) setErr(r.message ?? "Failed");
      else {
        toast.success("Scheduled");
        onClose();
        router.refresh();
      }
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Schedule #${job.number} · ${job.customerName}`} size="lg">
        <DialogBody>
          {err && (
            <Alert tone="danger">
              {err}
              {/book anyway/i.test(err) && (
                <div className="mt-2">
                  <Button size="sm" variant="secondary" onClick={() => save(true)}>
                    Book anyway
                  </Button>
                </div>
              )}
            </Alert>
          )}
          <JobStatusBadge status={job.status} />
          <ScheduleFields value={v} onChange={setV} members={members} crews={crews} interval={interval} weather={{ jobId: job.id }} />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} onClick={() => save(false)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

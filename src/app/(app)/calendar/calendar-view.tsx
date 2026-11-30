"use client";
import Link from "next/link";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TZDate } from "@date-fns/tz";
import { addDays, format } from "date-fns";
import { CalendarPlus, ChevronLeft, ChevronRight, GripVertical, Map as MapIcon, Printer, Search } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Avatar, Alert } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { JobStatusBadge } from "@/components/crm/status";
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
};

const SLOT_PX = 22; // per 30 minutes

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
        <h1 className="mr-auto text-[18px] font-semibold tracking-tight">{title}</h1>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter jobs" className="w-44 pl-8" aria-label="Filter jobs" />
        </div>
        <select value={person} onChange={(e) => setPerson(e.target.value)} className="h-9 rounded-md border border-border-strong bg-surface px-2 text-[13.5px]" aria-label="Filter by person">
          <option value="">Everyone</option>
          <option value="none">Unassigned</option>
          {p.members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </select>
        <div className="flex gap-1 rounded-md bg-surface-2 p-1">
          {(["day", "week", "month", "revenue"] as const).map((v) => (
            <Link key={v} href={viewHref(v)} className={cn("rounded px-2.5 py-1 text-[13px] font-medium capitalize", p.view === v ? "bg-surface shadow-sm" : "text-muted-foreground")}>
              {v === "day" ? "Day / crew" : v}
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-4 xl:flex-row">
        <div className="min-w-0 flex-1">
          {p.view === "week" && <WeekGrid {...p} days={days} jobs={jobs} holidayMap={holidayMap} onDrop={drop} onPick={setMoveJob} routeUrl={routeUrl} />}
          {p.view === "day" && <DayGrid {...p} day={p.anchor} jobs={dayJobs(p.anchor)} holiday={holidayMap.get(p.anchor)} onDrop={drop} onPick={setMoveJob} routeUrl={routeUrl(p.anchor)} />}
          {p.view === "month" && <MonthGrid {...p} days={days} jobsFor={dayJobs} holidayMap={holidayMap} onDrop={drop} />}
          {p.view === "revenue" && <RevenueView {...p} days={days} jobsFor={dayJobs} />}
        </div>
        <aside className="w-full shrink-0 xl:w-72">
          <Card>
            <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
              <p className="text-[13.5px] font-semibold">Unscheduled · {unsched.length}</p>
              {p.canCreate && (
                <Link href="/jobs/new" className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="New job">
                  <CalendarPlus />
                </Link>
              )}
            </div>
            <ul className="max-h-[60vh] space-y-1.5 overflow-y-auto p-2">
              {unsched.length === 0 && <li className="px-2 py-6 text-center text-[12.5px] text-muted-foreground">Nothing waiting to be scheduled.</li>}
              {unsched.filter(filter).map((j) => (
                <li
                  key={j.id}
                  draggable={p.canSchedule}
                  onDragStart={(e) => e.dataTransfer.setData("text/job", j.id)}
                  className="group flex cursor-grab items-start gap-1.5 rounded-md border border-border bg-surface p-2 text-[12.5px] shadow-sm"
                  style={{ borderLeft: `3px solid ${j.color ?? "var(--primary)"}` }}
                >
                  <GripVertical className="mt-0.5 size-3.5 shrink-0 text-subtle-foreground" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/jobs/${j.id}`} className="block truncate font-medium hover:underline">
                      {j.customerName}
                    </Link>
                    <p className="truncate text-muted-foreground">{j.title}</p>
                    {p.showMoney && <p className="tabular text-muted-foreground">{formatMoney(j.totalCents)}</p>}
                  </div>
                  {p.canSchedule && (
                    <button type="button" className="text-[12px] text-primary hover:underline" onClick={() => setMoveJob(j)}>
                      Book
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {p.canSchedule && <p className="border-t border-border px-3 py-2 text-[11.5px] text-subtle-foreground">Drag a job onto the calendar, or tap Book.</p>}
          </Card>
        </aside>
      </div>
      {pending && <span className="sr-only" aria-live="polite">Saving…</span>}
      {moveJob && <MoveDialog job={moveJob} {...p} onClose={() => setMoveJob(null)} />}
    </div>
  );
}

function JobBlock({ job, tz, showMoney, compact, onPick, canSchedule }: { job: Job; tz: string; showMoney: boolean; compact?: boolean; onPick?: (j: Job) => void; canSchedule: boolean }) {
  return (
    <div
      draggable={canSchedule && !["completed", "started", "en_route"].includes(job.status)}
      onDragStart={(e) => e.dataTransfer.setData("text/job", job.id)}
      className={cn("h-full overflow-hidden rounded-md border border-black/5 px-1.5 py-1 text-[11.5px] leading-tight text-white shadow-sm", statusTone[job.status])}
      style={{ background: job.color ?? "var(--primary)" }}
    >
      <Link href={`/jobs/${job.id}`} className="block font-semibold hover:underline" onClick={(e) => e.stopPropagation()}>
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
        <div key={i} style={{ height: SLOT_PX * 2 }} className="-translate-y-2 pr-1 text-right text-[11px] text-subtle-foreground">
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
            <JobBlock job={j} tz={tz} showMoney={showMoney} compact={h < SLOT_PX * 2} onPick={onPick} canSchedule={canSchedule} />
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
                <Link href={`/calendar?view=day&date=${d}`} className="block text-[12.5px] font-semibold hover:underline">
                  {format(new Date(`${d}T12:00:00Z`), "EEE d")}
                </Link>
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  {p.holidayMap.get(d) ? <span className="text-warning">{p.holidayMap.get(d)}</span> : `${dj.length} job${dj.length === 1 ? "" : "s"}`}
                  {p.showMoney && total > 0 && <span className="tabular">· {formatMoney(total, "CAD", { showCents: false })}</span>}
                  {route && (
                    <a href={route} target="_blank" rel="noreferrer" aria-label={`Route for ${d}`} className="ml-auto text-primary">
                      <MapIcon className="size-3.5" />
                    </a>
                  )}
                </p>
              </div>
            );
          })}
        </div>
        <div className="flex max-h-[70vh] overflow-y-auto pt-2">
          <TimeColumn start={p.dayStartHour} end={p.dayEndHour} />
          {p.days.map((d) => (
            <SlotColumn
              key={d}
              day={d}
              start={p.dayStartHour}
              end={p.dayEndHour}
              interval={p.interval}
              jobs={p.jobs.filter((j) => localDay(j.startsAt!, p.tz) === d)}
              tz={p.tz}
              showMoney={p.showMoney}
              closed={p.holidayMap.get(d)}
              onDrop={p.onDrop}
              onPick={p.onPick}
              canSchedule={p.canSchedule}
            />
          ))}
        </div>
      </div>
    </Card>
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
  const columns = [...p.members.map((m) => ({ id: m.userId as string | null, name: m.name, color: m.color })), { id: null, name: "Unassigned", color: null }];
  const total = p.jobs.reduce((s, j) => s + j.totalCents, 0);
  return (
    <div className="space-y-3">
      {p.holiday && <Alert tone="warning">Closed: {p.holiday}</Alert>}
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted-foreground">
        <span>
          {p.jobs.length} jobs{p.showMoney && ` · ${formatMoney(total)} booked`}
        </span>
        {p.routeUrl && (
          <a href={p.routeUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <MapIcon /> Open route in Google Maps
          </a>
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
                <div key={c.id ?? "none"} className="flex flex-1 items-center gap-1.5 border-l border-border px-2 py-2 text-[12.5px] font-semibold">
                  {c.id && <Avatar name={c.name} color={c.color} size={20} />} <span className="truncate">{c.name}</span>
                  <span className="ml-auto font-normal text-muted-foreground">{cj.length}</span>
                </div>
              );
            })}
          </div>
          <div className="flex max-h-[70vh] overflow-y-auto pt-2">
            <TimeColumn start={p.dayStartHour} end={p.dayEndHour} />
            {columns.map((c) => (
              <SlotColumn
                key={c.id ?? "none"}
                day={p.day}
                start={p.dayStartHour}
                end={p.dayEndHour}
                interval={p.interval}
                jobs={p.jobs.filter((j) => (c.id ? j.assignees.some((a) => a.id === c.id) : j.assignees.length === 0))}
                tz={p.tz}
                showMoney={p.showMoney}
                closed={p.holiday}
                onDrop={p.onDrop}
                onPick={p.onPick}
                canSchedule={p.canSchedule}
                assigneeId={c.id}
              />
            ))}
          </div>
        </div>
      </Card>
      <p className="text-[12px] text-subtle-foreground">Drop a job in someone&apos;s column to assign it to them at that time. Driving distance tracking needs Google Maps to be connected.</p>
    </div>
  );
}

function MonthGrid(p: Props & { days: string[]; jobsFor: (d: string) => Job[]; holidayMap: Map<string, string>; onDrop: (jobId: string, day: string, minutes: number | null) => void }) {
  const month = p.anchor.slice(0, 7);
  const today = p.today;
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-7 border-b border-border bg-surface-2/60 text-center text-[12px] font-medium text-muted-foreground">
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
                <Link href={`/calendar?view=day&date=${d}`} className="text-[12px] font-semibold hover:underline">
                  {Number(d.slice(8))}
                </Link>
                {p.showMoney && total > 0 && <span className="text-[10.5px] tabular text-muted-foreground">{formatMoney(total, "CAD", { compact: true })}</span>}
              </div>
              {p.holidayMap.get(d) && <p className="truncate text-[10.5px] text-warning">{p.holidayMap.get(d)}</p>}
              <ul className="space-y-0.5">
                {js.slice(0, 4).map((j) => (
                  <li key={j.id} draggable={p.canSchedule} onDragStart={(e) => e.dataTransfer.setData("text/job", j.id)}>
                    <Link href={`/jobs/${j.id}`} className="flex items-center gap-1 truncate rounded px-1 text-[11px] hover:bg-surface-2">
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: j.color ?? "var(--primary)" }} />
                      {format(new TZDate(new Date(j.startsAt!).getTime(), p.tz), "h:mma").toLowerCase()} {j.customerName}
                    </Link>
                  </li>
                ))}
                {js.length > 4 && (
                  <li>
                    <Link href={`/calendar?view=day&date=${d}`} className="px-1 text-[11px] text-primary">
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
      <div className="mb-4 flex flex-wrap gap-6 text-[13px]">
        <div>
          <p className="text-muted-foreground">Completed</p>
          <p className="text-[18px] font-semibold tabular">{formatMoney(tot.completed)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Still to do</p>
          <p className="text-[18px] font-semibold tabular">{formatMoney(tot.booked)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Jobs</p>
          <p className="text-[18px] font-semibold tabular">{tot.count}</p>
        </div>
        <p className="ml-auto self-end text-[12px] text-subtle-foreground">Job totals incl. tax, by scheduled day</p>
      </div>
      <div className="flex h-56 items-end gap-2">
        {rows.map((r) => (
          <div key={r.d} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex w-full max-w-12 flex-col justify-end" style={{ height: 180 }} title={`${formatMoney(r.completed)} completed, ${formatMoney(r.booked)} scheduled`}>
              <div className="w-full rounded-t bg-primary/35" style={{ height: `${(r.booked / max) * 100}%` }} />
              <div className={cn("w-full bg-primary", r.booked === 0 && "rounded-t")} style={{ height: `${(r.completed / max) * 100}%` }} />
            </div>
            <span className="text-[11px] text-muted-foreground">{format(new Date(`${r.d}T12:00:00Z`), p.days.length > 7 ? "d" : "EEE d")}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-[12px] text-muted-foreground">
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
          <ScheduleFields value={v} onChange={setV} members={members} crews={crews} interval={interval} />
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

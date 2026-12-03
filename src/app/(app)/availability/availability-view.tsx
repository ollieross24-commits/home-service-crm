"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck2, CalendarX2, ChevronLeft, ChevronRight, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { Avatar } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { addWorkDaysAction, cantWorkAction, removeWorkDaysAction, saveWeeklyAction } from "./actions";

export type DayState = { kind: "added" | "usual" | "off" | "requested"; start: string | null; end: string | null; note: string | null };
type Weekly = { weekday: number; start: string; end: string }[];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
const shift = (d: string, n: number) => iso(at(d) + n * 86_400_000);
const weekday = (d: string) => new Date(at(d)).getUTCDay();
const label = (d: string, o: Intl.DateTimeFormatOptions) => new Date(at(d)).toLocaleDateString("en-CA", { ...o, timeZone: "UTC" });

function hours(s: DayState) {
  if (s.kind === "off") return "Off";
  if (s.kind === "requested") return "Off?";
  if (!s.start || !s.end) return "Any time";
  const f = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    const hh = h % 12 || 12;
    return m ? `${hh}:${String(m).padStart(2, "0")}` : `${hh}`;
  };
  return `${f(s.start)}–${f(s.end)}${Number(s.end.slice(0, 2)) >= 12 ? "p" : "a"}`;
}

const TONE: Record<DayState["kind"], string> = {
  added: "bg-primary text-primary-foreground",
  usual: "bg-primary-soft text-primary",
  off: "bg-surface-2 text-muted-foreground line-through decoration-1",
  requested: "bg-warning-soft text-warning-foreground",
};

export function MyAvailability({ month, today, days, weekly, userId, name, self }: { month: string; today: string; days: Record<string, DayState>; weekly: Weekly; userId: string; name: string; self: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [anyTime, setAnyTime] = useState(true);
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("17:00");
  const [note, setNote] = useState("");
  const [pending, start_] = useTransition();
  const first = `${month}-01`;
  const cells = useMemo(() => {
    const out: (string | null)[] = Array(weekday(first)).fill(null);
    for (let d = first; d.slice(0, 7) === month; d = shift(d, 1)) out.push(d);
    while (out.length % 7) out.push(null);
    return out;
  }, [first, month]);
  const prev = label(shift(first, -1), { year: "numeric", month: "2-digit" }).slice(0, 7);
  const next = label(shift(first, 32), { year: "numeric", month: "2-digit" }).slice(0, 7);
  const q = (m: string) => `?month=${m}${self ? "&view=me" : `&person=${userId}`}`;
  const toggle = (d: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(d)) n.delete(d);
      else n.add(d);
      return n;
    });
  const list = [...picked].sort();
  const hasAdded = list.some((d) => days[d]?.kind === "added");
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string }>, done: string) =>
    start_(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.message ?? "Something went wrong");
      toast.success(done);
      setPicked(new Set());
      router.refresh();
    });
  const counts = useMemo(() => {
    let added = 0;
    let usual = 0;
    for (const d of cells) {
      if (!d || d < today) continue;
      if (days[d]?.kind === "added") added++;
      else if (days[d]?.kind === "usual") usual++;
    }
    return { added, usual };
  }, [cells, days, today]);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Link href={q(prev)} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Previous month">
            <ChevronLeft />
          </Link>
          <h2 className="min-w-0 flex-1 text-center text-[15px] font-semibold">{label(first, { month: "long", year: "numeric" })}</h2>
          <Link href={q(next)} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Next month">
            <ChevronRight />
          </Link>
        </div>
        <p className="px-4 pt-3 text-[13px] text-muted-foreground">
          {self ? "Tap the days you can work, then save them." : `Tap days to add or remove them for ${name}.`} {counts.added + counts.usual > 0 && `${counts.added + counts.usual} days open this month.`}
        </p>
        <div className="grid grid-cols-7 gap-1 p-3 text-center" role="grid" aria-label="Days you can work">
          {WEEKDAYS.map((w) => (
            <div key={w} className="pb-1 text-[11.5px] font-medium text-muted-foreground" role="columnheader">
              {w}
            </div>
          ))}
          {cells.map((d, i) => {
            if (!d) return <div key={`x${i}`} />;
            const s = days[d];
            const past = d < today;
            const on = picked.has(d);
            const dayName = label(d, { weekday: "long", month: "long", day: "numeric" });
            return (
              <button
                key={d}
                type="button"
                role="gridcell"
                disabled={past}
                aria-selected={on}
                aria-label={`${dayName}${s ? `, ${s.kind === "added" ? "can work" : s.kind === "usual" ? "usual day" : s.kind === "off" ? "time off" : "time off requested"} ${s.kind === "added" || s.kind === "usual" ? hours(s) : ""}` : ""}`.trim()}
                onClick={() => toggle(d)}
                className={cn(
                  "relative flex aspect-square min-h-11 flex-col items-center justify-start gap-0.5 rounded-lg border p-1 text-[13px] transition-colors sm:aspect-[5/4]",
                  past ? "border-transparent text-muted-foreground/50" : "border-border hover:border-primary/60",
                  on && "border-primary ring-2 ring-primary",
                  d === today && "font-bold",
                )}
              >
                <span>{Number(d.slice(8))}</span>
                {s && !past && <span className={cn("w-full truncate rounded px-0.5 text-[10.5px] leading-4", TONE[s.kind])}>{hours(s)}</span>}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 border-t border-border px-4 py-2.5 text-[12px] text-muted-foreground">
          <Key className={TONE.added} text="Added day" />
          <Key className={TONE.usual} text="Usual week" />
          <Key className={TONE.requested} text="Time off asked" />
          <Key className={TONE.off} text="Time off" />
        </div>
      </Card>

      <div className="space-y-5">
        {list.length > 0 ? (
          <Card className="space-y-3 p-4" aria-label="Selected days">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">
                  {list.length} day{list.length === 1 ? "" : "s"} picked
                </p>
                <p className="truncate text-[12.5px] text-muted-foreground">{list.map((d) => label(d, { month: "short", day: "numeric" })).join(", ")}</p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Clear picked days" onClick={() => setPicked(new Set())}>
                <X />
              </Button>
            </div>
            <label className="flex items-center gap-2 text-[13.5px]">
              <Checkbox checked={anyTime} onCheckedChange={(v) => setAnyTime(v === true)} aria-label="Any time that day" /> Any time that day
            </label>
            {!anyTime && (
              <div className="flex items-center gap-2">
                <Input type="time" aria-label="From" value={start} onChange={(e) => setStart(e.target.value)} />
                <span className="text-muted-foreground">to</span>
                <Input type="time" aria-label="Until" value={end} onChange={(e) => setEnd(e.target.value)} />
              </div>
            )}
            <Input aria-label="Note" placeholder="Note for the office (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
            <Button className="w-full" loading={pending} onClick={() => run(() => addWorkDaysAction({ userId, days: list, start: anyTime ? null : start, end: anyTime ? null : end, note: note || null }), `Saved ${list.length} day${list.length === 1 ? "" : "s"}`)}>
              <CalendarCheck2 /> {self ? "I can work these days" : "Can work these days"}
            </Button>
            <div className="flex gap-2">
              {hasAdded && (
                <Button variant="secondary" size="sm" className="flex-1" disabled={pending} onClick={() => run(() => removeWorkDaysAction({ userId, days: list.filter((d) => days[d]?.kind === "added") }), "Removed")}>
                  <Trash2 /> Remove added
                </Button>
              )}
              <Button variant="secondary" size="sm" className="flex-1" disabled={pending} onClick={() => run(() => cantWorkAction({ userId, days: list, reason: note || null }), self ? "Time off requested" : "Marked off")}>
                <CalendarX2 /> {self ? "Ask for time off" : "Mark as off"}
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="p-4 text-[13.5px] text-muted-foreground">
            <p className="font-medium text-foreground">Pick days on the calendar</p>
            <p className="mt-1">Choose one or several. You can set hours, add a note, or ask for the day off.</p>
          </Card>
        )}
        <WeeklyForm userId={userId} weekly={weekly} />
      </div>
    </div>
  );
}

function Key({ className, text }: { className: string; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className={cn("inline-block h-2.5 w-4 rounded-sm", className)} aria-hidden /> {text}
    </span>
  );
}

function WeeklyForm({ userId, weekly }: { userId: string; weekly: Weekly }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rows, setRows] = useState(() => DAY_NAMES.map((_, i) => {
    const w = weekly.find((x) => x.weekday === i);
    return { on: !!w, start: w?.start ?? "08:00", end: w?.end ?? "17:00" };
  }));
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Card className="p-4">
      <p className="text-[15px] font-semibold">Every week</p>
      <p className="mb-3 text-[12.5px] text-muted-foreground">Your usual days. They show on the calendar until you change them.</p>
      <div className="space-y-1.5">
        {DAY_NAMES.map((d, i) => (
          <div key={d} className="flex items-center gap-2 text-[13.5px]">
            <label className="flex w-28 items-center gap-2">
              <Checkbox checked={rows[i].on} onCheckedChange={(v) => set(i, { on: v === true })} aria-label={`Usually work ${d}`} /> {d.slice(0, 3)}
            </label>
            <input type="time" aria-label={`${d} from`} disabled={!rows[i].on} value={rows[i].start} onChange={(e) => set(i, { start: e.target.value })} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 disabled:opacity-40" />
            <input type="time" aria-label={`${d} until`} disabled={!rows[i].on} value={rows[i].end} onChange={(e) => set(i, { end: e.target.value })} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 disabled:opacity-40" />
          </div>
        ))}
      </div>
      <Button
        variant="secondary"
        className="mt-3 w-full"
        loading={pending}
        onClick={() =>
          start(async () => {
            const r = await saveWeeklyAction({ userId, slots: rows.flatMap((r, i) => (r.on ? [{ weekday: i, start: r.start, end: r.end }] : [])) });
            if (!r.ok) return void toast.error(r.message ?? "Couldn't save");
            toast.success("Usual week saved");
            router.refresh();
          })
        }
      >
        Save usual week
      </Button>
    </Card>
  );
}

export function TeamAvailability({ week, today, people, grid }: { week: string; today: string; people: { userId: string; name: string; color: string | null }[]; grid: Record<string, Record<string, DayState>> }) {
  const days = Array.from({ length: 7 }, (_, i) => shift(week, i));
  const perDay = days.map((d) => people.filter((p) => ["added", "usual"].includes(grid[p.userId]?.[d]?.kind ?? "")).length);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Link href={`?view=team&week=${shift(week, -7)}`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Previous week">
          <ChevronLeft />
        </Link>
        <h2 className="min-w-0 flex-1 text-center text-[15px] font-semibold">
          {label(days[0], { month: "short", day: "numeric" })} – {label(days[6], { month: "short", day: "numeric", year: "numeric" })}
        </h2>
        <Link href={`?view=team&week=${shift(week, 7)}`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Next week">
          <ChevronRight />
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-[13px]" aria-label="Who can work">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-surface px-4 py-2 text-left font-medium text-muted-foreground">Person</th>
              {days.map((d, i) => (
                <th key={d} className={cn("px-1.5 py-2 text-center font-medium", d === today ? "text-primary" : "text-muted-foreground")}>
                  <div>{label(d, { weekday: "short" })} {Number(d.slice(8))}</div>
                  <div className="text-[11px] font-normal">{perDay[i]} can work</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.userId} className="border-t border-border">
                <th scope="row" className="sticky left-0 z-10 bg-surface px-4 py-2 text-left font-medium">
                  <Link href={`?person=${p.userId}`} className="flex items-center gap-2 hover:underline">
                    <Avatar name={p.name} color={p.color ?? undefined} size={24} /> <span className="truncate">{p.name}</span>
                  </Link>
                </th>
                {days.map((d) => {
                  const s = grid[p.userId]?.[d];
                  return (
                    <td key={d} className="px-1 py-1.5 text-center">
                      {s ? (
                        <span title={s.note ?? undefined} className={cn("block rounded-md px-1 py-1 text-[12px]", TONE[s.kind])}>
                          {hours(s)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/50">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

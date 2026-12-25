"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dayKey } from "@/lib/booking-slots";
import { cn } from "@/lib/utils";

/** A free time with how many places it has left, for a group. None left means they can join the waitlist. */
export type Place = { at: string; left: number | null };

/**
 * A month of days, then the free times on the chosen day. `load` returns every free start between two moments; days
 * are grouped in the time zone of the person looking, so a late call never lands on the wrong date.
 */
export function SlotPicker({ load, timezone, value, onPick, horizonDays = 60, start }: { load: (from: string, to: string) => Promise<(string | Place)[]>; timezone: string; value: string | null; onPick: (iso: string, left: number | null) => void; horizonDays?: number; /** Opens on this date's month: when the meeting is now. */ start?: string }) {
  const today = dayKey(new Date(), timezone);
  const [first] = useState(() => (start ? dayKey(new Date(start), timezone) : today));
  const [month, setMonth] = useState((first > today ? first : today).slice(0, 7));
  const [last] = useState(() => dayKey(new Date(Date.now() + horizonDays * 86400_000), timezone).slice(0, 7));
  const [day, setDay] = useState<string | null>(null);
  const [got, setGot] = useState<Record<string, Place[] | "error">>({});
  const slots = got[month];
  const [y, m] = month.split("-").map(Number);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  };

  const fetchMonth = useCallback(async () => {
    try {
      // A day of slack on each side covers every time zone.
      const from = new Date(Math.max(Date.now(), Date.UTC(y, m - 1, 0)));
      const found = await load(from.toISOString(), new Date(Date.UTC(y, m, 2)).toISOString());
      return found.map((s) => (typeof s === "string" ? { at: s, left: null } : s)).filter((s) => dayKey(new Date(s.at), timezone).startsWith(month));
    } catch {
      return "error" as const;
    }
  }, [load, month, y, m, timezone]);
  useEffect(() => {
    let live = true;
    void fetchMonth().then((r) => {
      if (!live) return;
      setGot((g) => ({ ...g, [month]: r }));
      // Nothing left this month: open the next one instead of an empty grid.
      if (Array.isArray(r) && !r.length && month === today.slice(0, 7) && month < last) setMonth(shift(1));
      else if (Array.isArray(r) && r.length) {
        // A day with a free place first, and one with only a waitlist when there's nothing else.
        const free = r.filter((s) => s.left !== 0);
        const open = (free.length ? free : r).map((s) => dayKey(new Date(s.at), timezone));
        setDay((d) => d ?? (open.includes(first) ? first : open[0]));
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchMonth]);

  const byDay = useMemo(() => {
    const map = new Map<string, Place[]>();
    if (Array.isArray(slots)) for (const s of slots) map.set(dayKey(new Date(s.at), timezone), [...(map.get(dayKey(new Date(s.at), timezone)) ?? []), s]);
    return map;
  }, [slots, timezone]);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const name = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  const times = day ? byDay.get(day) : undefined;
  const label = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en", { ...o, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

  return (
    <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[15px] font-medium" aria-live="polite">
            {name}
          </p>
          <div className="flex">
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Previous month" disabled={month <= today.slice(0, 7)} onClick={() => { setDay(null); setMonth(shift(-1)); }}>
              <ChevronLeft />
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Next month" disabled={month >= last} onClick={() => { setDay(null); setMonth(shift(1)); }}>
              <ChevronRight />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <span key={d} className="pb-1 text-[12px] text-muted-foreground">
              {d}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {Array.from({ length: count }, (_, i) => {
            const d = `${month}-${String(i + 1).padStart(2, "0")}`;
            const open = byDay.has(d);
            const full = open && byDay.get(d)!.every((s) => s.left === 0);
            return (
              <button
                key={d}
                type="button"
                disabled={!open}
                aria-pressed={d === day}
                aria-label={`${label(d, { weekday: "long", month: "long", day: "numeric" })}${full ? ", full" : open ? "" : ", no times"}`}
                onClick={() => setDay(d)}
                className={cn("mx-auto grid size-10 place-items-center rounded-lg text-[14px] tabular-nums transition-colors", full ? "border border-border-strong text-muted-foreground hover:border-primary" : open ? "bg-primary-soft font-medium text-primary-soft-foreground hover:bg-primary hover:text-primary-foreground" : "text-muted-foreground/50", d === day && "border-primary bg-primary text-primary-foreground")}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>
      <div className="min-h-40">
        {slots === undefined ? (
          <p className="text-[13.5px] text-muted-foreground">Looking for free times…</p>
        ) : slots === "error" ? (
          <div className="space-y-2 text-[13.5px]">
            <p>Couldn&apos;t load the times.</p>
            <Button type="button" size="sm" variant="secondary" onClick={() => { setGot(({ [month]: _, ...rest }) => rest); void fetchMonth().then((r) => setGot((g) => ({ ...g, [month]: r }))); }}>
              Try again
            </Button>
          </div>
        ) : !byDay.size ? (
          <p className="text-[13.5px] text-muted-foreground">No free times this month.{month < last ? " Try the next one." : ""}</p>
        ) : !times ? (
          <p className="text-[13.5px] text-muted-foreground">Pick a day to see its times.</p>
        ) : (
          <>
            <p className="mb-2 text-[14px] font-medium">{label(day!, { weekday: "long", month: "short", day: "numeric" })}</p>
            <div className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-1" role="group" aria-label="Free times">
              {times.map(({ at, left }) => (
                <button key={at} type="button" aria-pressed={at === value} onClick={() => onPick(at, left)} className={cn(left === null ? "h-10" : "h-13", "rounded-lg border border-border-strong text-[14px] tabular-nums transition-colors hover:border-primary", at === value && "border-primary bg-primary text-primary-foreground")}>
                  {new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(at))}
                  {left !== null && <span className={cn("block text-[12px]", at !== value && "text-muted-foreground")}>{left === 0 ? "Full, waitlist" : left === 1 ? "1 place left" : `${left} places left`}</span>}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

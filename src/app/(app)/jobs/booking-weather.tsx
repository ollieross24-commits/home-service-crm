"use client";
import { useEffect, useState } from "react";
import { CloudOff, Wind } from "lucide-react";
import { WxChip, WxCredit, WxIcon, WxWarning, wxWords } from "@/components/crm/weather";
import { degLabel, isWetKind, mmLabel, WET_MM, type WxLevel, type WxView } from "@/lib/weather";
import { cn } from "@/lib/utils";

export type BookingWeather = {
  /** Whose forecast this is: the job's address, or the business's area when the address has no pin. Null: none. */
  at: "address" | "area" | null;
  /** The weather over the picked time. Null with no time picked, or past the end of the forecast. */
  slot: WxView | null;
  /** The next 7 days there, over working hours. */
  days: {
    day: string;
    /** "Today", "Sat". */
    name: string;
    /** "Saturday, Dec 12", for screen readers. */
    date: string;
    /** When work starts that day ("08:00"), for a day tapped before a time is picked. */
    open: string;
    view: WxView | null;
  }[];
  /** Good times close to the jobs already booked, best first. */
  moves: {
    /** For the form's datetime-local input: "2026-12-14T09:00". */
    local: string;
    /** "Mon, Dec 14", "Tomorrow". */
    day: string;
    time: string;
    /** "2.1 km from #1043 Ann Lee". */
    note: string;
    view: WxView | null;
  }[];
};

const TILE: Record<WxLevel, string> = {
  ok: "border-border bg-surface",
  watch: "border-warning/50 bg-warning-soft/70",
  bad: "border-danger/40 bg-danger-soft/70",
};

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * The forecast beside the booking form's time: a warning when the picked time will probably be rained out, the week
 * ahead (tap a day to book it at the same time), and the best open times around the jobs already booked.
 */
export function BookingWeatherPanel({
  local,
  duration,
  people,
  addressId,
  pin,
  jobId,
  onPick,
}: {
  local: string;
  duration: number;
  people: readonly string[];
  addressId?: string | null;
  pin?: { lat: number | null; lng: number | null } | null;
  jobId?: string | null;
  onPick: (local: string) => void;
}) {
  // The question as a string, so the lookup below only runs again when something in it changes.
  const p = new URLSearchParams();
  if (addressId) p.set("addressId", addressId);
  else if (pin?.lat != null && pin.lng != null) {
    p.set("lat", String(pin.lat));
    p.set("lng", String(pin.lng));
  }
  if (jobId) p.set("jobId", jobId);
  if (LOCAL.test(local)) p.set("at", local.slice(0, 16));
  p.set("minutes", String(duration));
  const who = [...new Set(people)].sort();
  if (who.length) p.set("people", who.join(","));
  const qs = p.toString();

  const [got, setGot] = useState<{ qs: string; data: BookingWeather | null } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    // Wait for typing to settle, and drop answers to questions no longer asked.
    const t = setTimeout(() => {
      fetch(`/api/weather/booking?${qs}`, { signal: ctl.signal, cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<BookingWeather>) : null))
        .then((data) => setGot({ qs, data }))
        .catch(() => {
          if (!ctl.signal.aborted) setGot({ qs, data: null });
        });
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [qs]);

  const data = got?.data ?? null;
  const loading = got?.qs !== qs;
  if (!data) return loading && !got ? <p className="text-[12.5px] text-muted-foreground">Checking the forecast…</p> : null;

  const pickedDay = LOCAL.test(local) ? local.slice(0, 10) : null;
  const pickedTime = LOCAL.test(local) ? local.slice(11, 16) : null;
  const forecast = data.days.some((d) => d.view);

  return (
    <div className={cn("space-y-3 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
      {data.slot &&
        (data.slot.verdict.level === "ok" ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
            Forecast for that time <WxChip view={data.slot} label />
          </p>
        ) : (
          <WxWarning view={data.slot}>{data.moves.length > 0 && <p className="mt-1 opacity-90">A suggested time below avoids it.</p>}</WxWarning>
        ))}

      {forecast && (
        <section aria-labelledby="booking-week">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <h3 id="booking-week" className="text-[13px] font-medium">
              {data.at === "area" ? "This week in your area" : "This week there"}
            </h3>
            <span className="text-[11.5px] text-muted-foreground">Tap a day to book it</span>
          </div>
          <ol className="grid grid-cols-7 gap-1">
            {data.days.map((d) => {
              const s = d.view?.summary;
              const level = d.view?.verdict.level ?? "ok";
              const wet = s && s.mm >= 0.1 && (isWetKind(s.sky.kind) || s.mm >= WET_MM);
              const windy = s?.wind != null && s.wind >= 25;
              const on = d.day === pickedDay;
              return (
                <li key={d.day} className="min-w-0">
                  <button
                    type="button"
                    aria-pressed={on}
                    title={d.view ? wxWords(d.view) : "No forecast"}
                    onClick={() => onPick(`${d.day}T${pickedTime ?? d.open}`)}
                    className={cn(
                      "flex w-full flex-col items-center rounded-lg border px-0.5 py-1.5 text-center transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      TILE[level],
                      on && "border-primary ring-1 ring-primary",
                    )}
                  >
                    <span className="sr-only">
                      {d.date}. {d.view ? wxWords(d.view) : "No forecast"}
                    </span>
                    <span aria-hidden className="flex w-full flex-col items-center">
                      <span className={cn("text-[11.5px] font-medium", on && "text-primary")}>{d.name}</span>
                      {s ? (
                        <>
                          <WxIcon kind={s.sky.kind} className="my-1 size-5" />
                          <span className="text-[13px] font-semibold leading-tight tabular">{s.hi != null ? degLabel(s.hi) : "–"}</span>
                          <span className={cn("inline-flex h-4 items-center gap-0.5 text-[11px] leading-4 whitespace-nowrap tabular", wet ? "text-info" : "text-muted-foreground")}>
                            {wet ? (
                              mmLabel(s.mm)
                            ) : windy ? (
                              <>
                                <Wind className="size-3" />
                                {Math.round(s.wind!)}
                              </>
                            ) : null}
                          </span>
                        </>
                      ) : (
                        <span className="my-2 text-[11px] text-muted-foreground">–</span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {data.moves.length > 0 && (
        <section aria-labelledby="booking-moves">
          <h3 id="booking-moves" className="mb-1.5 text-[13px] font-medium">
            Suggested times
          </h3>
          <div className="space-y-1.5">
            {data.moves.map((m) => (
              <button
                key={m.local}
                type="button"
                aria-pressed={m.local === local.slice(0, 16)}
                onClick={() => onPick(m.local)}
                className="flex w-full items-center gap-3 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-primary aria-pressed:bg-primary-soft"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">
                    {m.day} · <span className="tabular">{m.time}</span>
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">{m.note}</span>
                </span>
                {m.view ? (
                  <WxChip view={m.view} />
                ) : forecast ? (
                  <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-2 text-[11.5px] text-muted-foreground" title="Too far out for a forecast yet">
                    <CloudOff className="size-3" aria-hidden /> No forecast
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </section>
      )}

      {forecast && <WxCredit className="block text-right" />}
    </div>
  );
}

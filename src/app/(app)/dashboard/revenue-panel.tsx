"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Pencil, Target, TrendingDown, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import type { PanelBucket, Period, RevenuePanel as Panel } from "@/server/domain/dashboard";
import { loadRevenuePanelAction, setRevenueGoalAction } from "./actions";

const PERIODS: { key: Period; label: string; noun: string }[] = [
  { key: "day", label: "Day", noun: "day" },
  { key: "week", label: "Week", noun: "week" },
  { key: "month", label: "Month", noun: "month" },
  { key: "year", label: "Year", noun: "year" },
];

const METRICS = [
  { key: "revenue", label: "Revenue", help: "Jobs finished, before tax" },
  { key: "collected", label: "Collected", help: "Payments received" },
  { key: "expenses", label: "Expenses", help: "Spending before tax" },
  { key: "profit", label: "Profit", help: "Revenue minus expenses" },
] as const;
type Metric = (typeof METRICS)[number]["key"];

const value = (b: PanelBucket, m: Metric) => (m === "profit" ? b.revenue - b.expenses : b[m]);

/** Counts up to the new number when it changes (the dashboard's one bit of motion). */
function useCountUp(target: number) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const start = from.current;
    if (reduce || start === target) {
      from.current = target;
      setShown(target);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 650);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(start + (target - start) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}

function rangeLabel(p: Panel, tz: string) {
  const s = new Date(p.start);
  const e = new Date(new Date(p.end).getTime() - 1);
  const f = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-CA", { timeZone: tz, ...o });
  if (p.period === "day") return f(s, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  if (p.period === "week") return `${f(s, { month: "short", day: "numeric" })} – ${f(e, { month: "short", day: "numeric", year: "numeric" })}`;
  if (p.period === "month") return f(s, { month: "long", year: "numeric" });
  return f(s, { year: "numeric" });
}

function bucketLabel(key: string, unit: Panel["unit"], short: boolean) {
  if (unit === "hour") {
    const h = Number(key.slice(11, 13));
    return short ? (h % 12 || 12) + (h < 12 ? "a" : "p") : `${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`;
  }
  if (unit === "day") {
    const d = new Date(`${key}T12:00:00`);
    return short ? String(d.getDate()) : d.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" });
  }
  const d = new Date(`${key}-15T12:00:00`);
  return d.toLocaleDateString("en-CA", short ? { month: "short" } : { month: "long", year: "numeric" });
}

export function RevenuePanel({ initial, tz, currency, canSetGoal }: { initial: Panel; tz: string; currency: string; canSetGoal: boolean }) {
  const [panel, setPanel] = useState(initial);
  const [metric, setMetric] = useState<Metric>("revenue");
  const [pending, start] = useTransition();
  const [hover, setHover] = useState<number | null>(null);

  const load = (period: Period, offset: number) =>
    start(async () => {
      const next = await loadRevenuePanelAction(period, offset);
      if (next) setPanel(next);
      setHover(null);
    });

  const total = metric === "profit" ? panel.totals.profit : panel.totals[metric];
  const prev = metric === "profit" ? panel.previous.profit : panel.previous[metric];
  const shown = useCountUp(total);
  const change = prev !== 0 ? Math.round(((total - prev) / Math.abs(prev)) * 100) : null;
  const noun = PERIODS.find((p) => p.key === panel.period)!.noun;
  const values = panel.buckets.map((b) => value(b, metric));
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  const hasNeg = values.some((v) => v < 0);
  const empty = values.every((v) => v === 0);
  const m = METRICS.find((x) => x.key === metric)!;
  const step = panel.buckets.length > 14 ? Math.ceil(panel.buckets.length / 8) : 1;

  return (
    <section aria-label="Money" className={cn("revenue-panel relative overflow-hidden rounded-2xl border border-border bg-surface", pending && "opacity-80")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="flex rounded-full bg-surface-2 p-1" role="tablist" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={panel.period === p.key}
              onClick={() => load(p.key, 0)}
              className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors", panel.period === p.key ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-[13px] text-muted-foreground tabular">{rangeLabel(panel, tz)}</span>
          <button type="button" aria-label={`Previous ${noun}`} onClick={() => load(panel.period, panel.offset + 1)} className="flex size-8 items-center justify-center rounded-full border border-border hover:bg-surface-2">
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" aria-label={`Next ${noun}`} disabled={panel.offset === 0} onClick={() => load(panel.period, panel.offset - 1)} className="flex size-8 items-center justify-center rounded-full border border-border hover:bg-surface-2 disabled:opacity-40">
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid gap-6 px-4 pb-2 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div>
          <p className="text-[13px] text-muted-foreground">
            {m.label} <span className="text-subtle-foreground">· {m.help}</span>
          </p>
          <p className="revenue-figure mt-1 tabular" aria-live="polite">
            {formatMoney(shown, currency)}
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
            {change !== null ? (
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium", change >= 0 === (metric !== "expenses") ? "bg-success-soft text-success" : "bg-danger-soft text-danger")}>
                {change >= 0 ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
                {change >= 0 ? "Up" : "Down"} {Math.abs(change)}%
              </span>
            ) : null}
            <span>
              {change !== null ? `vs the ${noun} before (${formatMoney(prev, currency)})` : `Nothing the ${noun} before`}
              {metric === "revenue" && panel.totals.jobs > 0 ? ` · ${panel.totals.jobs} job${panel.totals.jobs === 1 ? "" : "s"}` : ""}
            </span>
          </p>
        </div>
        <Goal goal={panel.goal} currency={currency} canSet={canSetGoal} onSaved={() => load(panel.period, panel.offset)} />
      </div>

      {/* Bars for the chosen measure. One series, so no legend: the tab names it. */}
      <div className="relative px-4 sm:px-6">
        <div className="relative h-40 sm:h-48" onMouseLeave={() => setHover(null)}>
          {empty ? (
            <p className="absolute inset-0 flex items-center justify-center text-[13.5px] text-muted-foreground">Nothing yet for this {noun}.</p>
          ) : (
            <div className={cn("absolute inset-0 flex gap-[2px]", hasNeg ? "items-center" : "items-end")} aria-hidden>
              {values.map((v, i) => {
                const h = (Math.abs(v) / max) * (hasNeg ? 50 : 100);
                return (
                  <div key={panel.buckets[i].key} className="relative flex h-full flex-1 cursor-default flex-col justify-end" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)}>
                    <div className={cn("flex h-full w-full", hasNeg ? "flex-col" : "items-end")}>
                      {hasNeg ? (
                        <>
                          <div className="flex h-1/2 items-end">{v > 0 && <Bar h={(h / 50) * 100} active={hover === i} />}</div>
                          <div className="flex h-1/2 items-start">{v < 0 && <Bar h={(h / 50) * 100} active={hover === i} negative />}</div>
                        </>
                      ) : (
                        <Bar h={h} active={hover === i} />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {hover !== null && !empty && (
            <div
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[12.5px] shadow-md"
              style={{ left: `${((hover + 0.5) / values.length) * 100}%` }}
            >
              <p className="text-muted-foreground">{bucketLabel(panel.buckets[hover].key, panel.unit, false)}</p>
              <p className="font-semibold tabular">{formatMoney(values[hover], currency)}</p>
            </div>
          )}
        </div>
        <div className="mt-1.5 flex gap-[2px] text-[11px] text-subtle-foreground" aria-hidden>
          {panel.buckets.map((b, i) => (
            <span key={b.key} className="flex-1 truncate text-center">
              {i % step === 0 ? bucketLabel(b.key, panel.unit, true) : ""}
            </span>
          ))}
        </div>
        <table className="sr-only">
          <caption>
            {m.label} by {panel.unit}
          </caption>
          <tbody>
            {panel.buckets.map((b, i) => (
              <tr key={b.key}>
                <th scope="row">{bucketLabel(b.key, panel.unit, false)}</th>
                <td>{formatMoney(values[i], currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-1 border-t border-border p-2 sm:grid-cols-4" role="tablist" aria-label="Measure">
        {METRICS.map((x) => {
          const v = x.key === "profit" ? panel.totals.profit : panel.totals[x.key];
          return (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={metric === x.key}
              onClick={() => setMetric(x.key)}
              className={cn("rounded-xl px-3 py-2.5 text-left transition-colors", metric === x.key ? "bg-primary-soft text-foreground ring-1 ring-primary/50" : "hover:bg-surface-2")}
            >
              <span className={cn("block text-[12.5px]", metric === x.key ? "text-primary-soft-foreground" : "text-muted-foreground")}>{x.label}</span>
              <span className="block text-[15px] font-semibold tabular">{formatMoney(v, currency, { compact: Math.abs(v) >= 1_000_000 })}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Bar({ h, active, negative }: { h: number; active: boolean; negative?: boolean }) {
  return (
    <div
      className={cn("w-full transition-[height,opacity] duration-300", negative ? "rounded-b-[4px] bg-danger" : "rounded-t-[4px] bg-primary", active ? "opacity-100" : "opacity-75")}
      style={{ height: `${Math.max(h, h > 0 ? 2 : 0)}%` }}
    />
  );
}

function Goal({ goal, currency, canSet, onSaved }: { goal: Panel["goal"]; currency: string; canSet: boolean; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const save = (fd: FormData) =>
    start(async () => {
      const r = await setRevenueGoalAction(Number(fd.get("goal")));
      if (!r.ok) return void toast.error(r.message);
      toast.success("Goal saved");
      setEditing(false);
      onSaved();
    });

  if (editing || (!goal && canSet)) {
    return editing ? (
      <form action={save} className="self-start rounded-xl border border-border bg-surface-2/50 p-3">
        <label htmlFor="goal" className="text-[13px] font-medium">
          Monthly revenue goal
        </label>
        <div className="mt-2 flex gap-2">
          <input id="goal" name="goal" type="number" min={0} step={100} defaultValue={goal ? goal.cents / 100 : ""} placeholder="10000" className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[14px] tabular" autoFocus />
          <button disabled={pending} className="h-9 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground">
            Save
          </button>
        </div>
      </form>
    ) : (
      <button type="button" onClick={() => setEditing(true)} className="flex items-center gap-3 self-start rounded-xl border border-dashed border-border-strong p-3 text-left hover:bg-surface-2/60">
        <Target className="size-5 text-primary" aria-hidden />
        <span className="text-[13px]">
          <span className="block font-medium">Set a monthly goal</span>
          <span className="text-muted-foreground">Watch it fill up as jobs finish.</span>
        </span>
      </button>
    );
  }
  if (!goal) return null;
  const pct = Math.min(100, Math.round((goal.monthRevenue / goal.cents) * 100));
  const left = Math.max(0, goal.cents - goal.monthRevenue);
  return (
    <div className="self-start rounded-xl border border-border bg-surface-2/50 p-3">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-[13px] font-medium">
          <Target className="size-4 text-primary" aria-hidden /> This month&apos;s goal
        </p>
        {canSet && (
          <button type="button" onClick={() => setEditing(true)} aria-label="Change goal" className="rounded p-1 text-muted-foreground hover:bg-surface">
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
      <p className="mt-2 text-[22px] font-semibold tabular">{pct}%</p>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Goal progress">
        <div className="goal-fill h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-[12.5px] text-muted-foreground">
        {formatMoney(goal.monthRevenue, currency)} of {formatMoney(goal.cents, currency)}
        {pct >= 100 ? " · goal hit" : ` · ${formatMoney(left, currency)} to go`}
      </p>
    </div>
  );
}

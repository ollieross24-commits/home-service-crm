"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Flag, Lock, Pencil, Target, TrendingDown, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import type { PanelBucket, Period, RevenueForecast, RevenuePanel as Panel } from "@/server/domain/dashboard";
import type { AiOutlook } from "@/server/domain/ai/outlook";
import { AiReasons, WhichProjection } from "./ai-outlook";
import { loadRevenuePanelAction, setRevenueGoalAction } from "./actions";

const PERIODS: { key: Period; label: string; noun: string }[] = [
  { key: "day", label: "Day", noun: "day" },
  { key: "week", label: "Week", noun: "week" },
  { key: "month", label: "Month", noun: "month" },
  { key: "year", label: "Year", noun: "year" },
];

const METRICS = [
  { key: "revenue", label: "Revenue", help: "Jobs finished, before tax" },
  { key: "profit", label: "Profit", help: "Revenue minus expenses" },
  { key: "expenses", label: "Expenses", help: "Spending before tax" },
  { key: "arr", label: "ARR", help: "Yearly value of active service plans" },
  { key: "collected", label: "Collected", help: "Payments received" },
] as const;
type Metric = (typeof METRICS)[number]["key"] | "forecast";

const value = (b: PanelBucket, m: Exclude<Metric, "forecast">) => (m === "profit" ? b.revenue - b.expenses : b[m]);
const monthName = (key: string, o: Intl.DateTimeFormatOptions = { month: "short", year: "numeric" }) => new Date(`${key}-15T12:00:00`).toLocaleDateString("en-CA", o);

/** Counts up to the new number when it changes. */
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
  return monthName(key, short ? { month: "short" } : { month: "long", year: "numeric" });
}

export function RevenuePanel({ initial, forecast, outlook, tz, currency, canSetGoal }: { initial: Panel; forecast: RevenueForecast | null; /** Null when the AI isn't switched on for this person. */ outlook: AiOutlook | null; tz: string; currency: string; canSetGoal: boolean }) {
  const [panel, setPanel] = useState(initial);
  const [metric, setMetric] = useState<Metric>("revenue");
  const [pending, start] = useTransition();

  const load = (period: Period, offset: number) =>
    start(async () => {
      const next = await loadRevenuePanelAction(period, offset);
      if (next) setPanel(next);
    });
  const noun = PERIODS.find((p) => p.key === panel.period)!.noun;

  return (
    <section aria-label="Money" className={cn("overflow-hidden rounded-xl border border-border bg-surface", pending && "opacity-80")}>
      {/* What to look at: every measure with its total, plus the forecast. Scrolls sideways on a phone. */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-border p-2 [scrollbar-width:none]" role="tablist" aria-label="Measure">
        {METRICS.map((x) => {
          const v = x.key === "profit" ? panel.totals.profit : panel.totals[x.key];
          return (
            <MetricTab key={x.key} selected={metric === x.key} onSelect={() => setMetric(x.key)} label={x.label}>
              {shortMoney(v, currency)}
            </MetricTab>
          );
        })}
        {forecast && (
          <MetricTab selected={metric === "forecast"} onSelect={() => setMetric("forecast")} label="Next 12 months">
            {forecast.status === "ready" ? shortMoney(forecast.total.expected, currency) : <span className="inline-flex items-center gap-1 text-muted-foreground"><Lock className="size-3" aria-hidden /> Soon</span>}
          </MetricTab>
        )}
      </div>

      {metric === "forecast" && forecast ? (
        <Projection f={forecast} o={outlook} currency={currency} tz={tz} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-6">
            <div className="flex rounded-lg bg-surface-2 p-0.5" role="tablist" aria-label="Period">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  role="tab"
                  aria-selected={panel.period === p.key}
                  onClick={() => load(p.key, 0)}
                  className={cn("rounded-md px-3 py-1 text-small font-medium transition-colors", panel.period === p.key ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5">
              <button type="button" aria-label={`Previous ${noun}`} onClick={() => load(panel.period, panel.offset + 1)} className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground">
                <ChevronLeft className="size-4" />
              </button>
              <span className="min-w-0 px-1 text-center text-small font-medium tabular">{rangeLabel(panel, tz)}</span>
              <button type="button" aria-label={`Next ${noun}`} disabled={panel.offset === 0} onClick={() => load(panel.period, panel.offset - 1)} className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground disabled:opacity-30">
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
          <MeasureView panel={panel} metric={metric === "forecast" ? "revenue" : metric} noun={noun} currency={currency} canSetGoal={canSetGoal} onGoalSaved={() => load(panel.period, panel.offset)} />
        </>
      )}
    </section>
  );
}

function MetricTab({ selected, onSelect, label, children }: { selected: boolean; onSelect: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        "shrink-0 rounded-xl px-3.5 py-2 text-left transition-colors",
        selected ? "bg-primary-soft" : "hover:bg-surface-2",
      )}
    >
      <span className={cn("block text-caption font-medium", selected ? "text-primary" : "text-muted-foreground")}>{label}</span>
      <span className="block text-lead font-semibold tabular">{children}</span>
    </button>
  );
}

function MeasureView({ panel, metric, noun, currency, canSetGoal, onGoalSaved }: { panel: Panel; metric: Exclude<Metric, "forecast">; noun: string; currency: string; canSetGoal: boolean; onGoalSaved: () => void }) {
  const total = metric === "profit" ? panel.totals.profit : panel.totals[metric];
  const prev = metric === "profit" ? panel.previous.profit : panel.previous[metric];
  const shown = useCountUp(total);
  const change = prev !== 0 ? Math.round(((total - prev) / Math.abs(prev)) * 100) : null;
  const m = METRICS.find((x) => x.key === metric)!;
  const values = panel.buckets.map((b) => value(b, metric));
  const good = metric === "expenses" ? (change ?? 0) <= 0 : (change ?? 0) >= 0;
  const step = panel.buckets.length > 14 ? Math.ceil(panel.buckets.length / 7) : 1;

  return (
    <>
      <div className="grid gap-5 px-4 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <p className="text-small text-muted-foreground">
            {m.label} <span className="text-subtle-foreground">· {m.help}</span>
          </p>
          <p className="money-figure mt-1 tabular" aria-live="polite">
            {formatMoney(shown, currency)}
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-small text-muted-foreground">
            {change !== null && (
              <span className={cn("inline-flex items-center gap-1 font-semibold", good ? "text-success" : "text-danger")}>
                {change >= 0 ? <TrendingUp className="size-4" aria-hidden /> : <TrendingDown className="size-4" aria-hidden />}
                {change >= 0 ? "+" : "−"}
                {Math.abs(change)}%
              </span>
            )}
            <span>
              {metric === "arr" ? (change !== null ? `since the start of this ${noun} (${formatMoney(prev, currency)})` : `No plans running at the start of this ${noun}`) : change !== null ? `vs the ${noun} before (${formatMoney(prev, currency)})` : `Nothing the ${noun} before`}
              {metric === "revenue" && panel.totals.jobs > 0 ? ` · ${panel.totals.jobs} job${panel.totals.jobs === 1 ? "" : "s"}` : ""}
            </span>
          </p>
        </div>
        <Goal goal={panel.goal} currency={currency} canSet={canSetGoal} onSaved={onGoalSaved} />
      </div>

      <div className="px-4 pb-4 pt-3 sm:px-6">
        <LineChart
          ariaHidden
          height="h-40 sm:h-52"
          series={[{ values, kind: metric === "arr" ? "solid" : "bars" }]}
          labels={panel.buckets.map((b, i) => (i % step === 0 ? bucketLabel(b.key, panel.unit, true) : ""))}
          tip={(i) => ({ title: bucketLabel(panel.buckets[i].key, panel.unit, false), lines: [formatMoney(values[i], currency)] })}
          empty={values.every((v) => v === 0) ? (metric === "arr" ? "No service plans running yet." : `Nothing yet for this ${noun}.`) : null}
        />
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
    </>
  );
}

/* ---------- Chart ---------- */

/** Bars for money moving in or out over a period; a line for something that stands at a level, like ARR. */
type Series = { values: (number | null)[]; kind: "solid" | "dashed" | "bars"; band?: { low: (number | null)[]; high: (number | null)[] } };

/** Smooth line without overshooting the real points (monotone cubic). */
function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : "";
  const n = pts.length;
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]);
  const s = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (dx[i] || 1));
  const m = pts.map((_, i) => (i === 0 ? s[0] : i === n - 1 ? s[n - 2] : s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${pts[i][0] + h},${pts[i][1] + m[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - m[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

function LineChart({
  series,
  labels,
  tip,
  empty,
  height,
  rules = [],
  marks = [],
  divider,
  ariaHidden,
}: {
  series: Series[];
  labels: string[];
  tip: (i: number) => { title: string; lines: string[] };
  empty?: string | null;
  height: string;
  /** Horizontal reference lines, e.g. revenue barriers. */
  rules?: { y: number; label: string; tone: "done" | "next" | "later" }[];
  /** Dots on the line at a point, e.g. where a barrier breaks. */
  marks?: { i: number; y: number; label: string }[];
  /** Index where the past ends and the forecast begins. */
  divider?: number;
  ariaHidden?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = labels.length;
  const all = series.flatMap((s) => [...s.values, ...(s.band?.high ?? []), ...(s.band?.low ?? [])]).filter((v): v is number => v !== null);
  const visibleRules = rules.filter((r) => r.y <= Math.max(...all, 0) * 1.25);
  const max = Math.max(1, ...all, ...visibleRules.map((r) => r.y)) * 1.08;
  const min = Math.min(0, ...all) * 1.08;
  const W = 1000;
  const H = 300;
  const bars = series.some((s) => s.kind === "bars");
  // Bars sit in the middle of equal slots; lines run edge to edge.
  const x = (i: number) => (bars ? ((i + 0.5) / n) * W : n <= 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v: number) => H - ((v - min) / (max - min || 1)) * H;
  const pts = (vals: (number | null)[]) => vals.map((v, i) => (v === null ? null : ([x(i), y(v)] as [number, number]))).filter((p): p is [number, number] => p !== null);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = (e.clientX - r.left) / r.width;
    const i = bars ? Math.floor(f * n) : Math.round(f * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const hv = hover !== null ? series.map((s) => s.values[hover]).find((v) => v !== null && v !== undefined) : null;

  return (
    <div>
      <div className={cn("relative touch-pan-y", height)} onPointerMove={empty ? undefined : onMove} onPointerLeave={() => setHover(null)} aria-hidden={ariaHidden}>
        {empty ? (
          <p className="absolute inset-0 flex items-center justify-center rounded-xl border border-dashed border-border text-body text-muted-foreground">{empty}</p>
        ) : (
          <>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible text-primary">
              <defs>
                <linearGradient id="money-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
              </defs>
              {/* Recessive guides: zero, and a forecast divider. */}
              <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              {divider !== undefined && <line x1={x(divider - 0.5)} x2={x(divider - 0.5)} y1={0} y2={H} className="stroke-border-strong" strokeDasharray="2 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
              {visibleRules.map((r) => (
                <line key={r.y} x1={0} x2={W} y1={y(r.y)} y2={y(r.y)} className={r.tone === "done" ? "stroke-success/60" : r.tone === "next" ? "stroke-warning" : "stroke-border-strong"} strokeDasharray="6 5" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
              ))}
              {series.map((s, k) => {
                if (s.kind === "bars") {
                  const w = Math.max(2, (W / n) * 0.62);
                  return (
                    <g key={k}>
                      {s.values.map((v, i) =>
                        v ? <rect key={i} x={x(i) - w / 2} width={w} y={Math.min(y(v), y(0))} height={Math.max(2, Math.abs(y(v) - y(0)))} className={v < 0 ? "fill-danger" : "fill-primary"} opacity={hover === null || hover === i ? 0.9 : 0.45} /> : null,
                      )}
                    </g>
                  );
                }
                const p = pts(s.values);
                if (!p.length) return null;
                const line = smoothPath(p);
                const band = s.band ? [...pts(s.band.high), ...pts(s.band.low).reverse()] : null;
                return (
                  <g key={k}>
                    {band && band.length > 2 && <path d={`M${band.map((q) => q.join(",")).join(" L")} Z`} fill="currentColor" opacity={0.1} />}
                    {s.kind === "solid" && <path d={`${line} L${p[p.length - 1][0]},${y(Math.max(0, min))} L${p[0][0]},${y(Math.max(0, min))} Z`} fill="url(#money-fill)" />}
                    <path d={line} fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={s.kind === "dashed" ? "5 5" : undefined} vectorEffect="non-scaling-stroke" />
                  </g>
                );
              })}
            </svg>
            {visibleRules.map((r) => (
              <span key={r.y} className={cn("pointer-events-none absolute right-0 -translate-y-full pb-0.5 text-micro font-medium tabular", r.tone === "done" ? "text-success" : r.tone === "next" ? "text-warning-text" : "text-subtle-foreground")} style={{ top: `${(y(r.y) / H) * 100}%` }}>
                {r.label}
              </span>
            ))}
            {marks.map((mk) => (
              <span key={mk.i} title={mk.label} className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-warning shadow" style={{ left: `${(x(mk.i) / W) * 100}%`, top: `${(y(mk.y) / H) * 100}%` }} />
            ))}
            {hover !== null && hv !== null && hv !== undefined && (
              <>
                <span className="pointer-events-none absolute inset-y-0 w-px bg-border-strong" style={{ left: `${(x(hover) / W) * 100}%` }} />
                <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-primary shadow" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(hv) / H) * 100}%` }} />
                <div
                  className={cn("pointer-events-none absolute top-0 z-10 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-small shadow-md", hover > n / 2 ? "-translate-x-full -ml-2" : "ml-2")}
                  style={{ left: `${(x(hover) / W) * 100}%` }}
                >
                  <p className="text-muted-foreground">{tip(hover).title}</p>
                  {tip(hover).lines.map((l) => (
                    <p key={l} className="font-semibold tabular">
                      {l}
                    </p>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
      <div className="relative mt-1.5 h-4 text-micro text-subtle-foreground" aria-hidden>
        {labels.map((l, i) =>
          l ? (
            <span key={i} className={cn("absolute whitespace-nowrap", i === 0 ? "" : i === n - 1 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${(x(i) / W) * 100}%` }}>
              {l}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

/* ---------- Forecast ---------- */

/** Whole dollars, and "$1.2M"-style once it gets big. */
const shortMoney = (c: number, currency: string) => formatMoney(c, currency, { compact: Math.abs(c) >= 100_000_00, showCents: false });

/** The forecast from past months, and for somebody with the AI switched on, one that also knows what they said about their year. */
function Projection({ f, o, currency, tz }: { f: RevenueForecast; o: AiOutlook | null; currency: string; tz: string }) {
  const [ai, setAi] = useState(o?.forecast?.status === "ready");
  if (!o) return <ForecastView f={f} currency={currency} />;
  return (
    <>
      <WhichProjection ai={ai} onPick={setAi} />
      {ai && !o.forecast ? (
        <AiReasons o={o} tz={tz} />
      ) : (
        <ForecastView f={(ai && o.forecast) || f} currency={currency} ai={ai}>
          {ai && <AiReasons o={o} tz={tz} />}
        </ForecastView>
      )}
    </>
  );
}

function ForecastView({ f, currency, ai = false, children }: { f: RevenueForecast; currency: string; ai?: boolean; /** Why it looks like this, under the chart. */ children?: ReactNode }) {
  if (f.status === "locked") {
    const pct = Math.round((f.monthsHave / f.monthsNeed) * 100);
    return (
      <div className="flex flex-col items-start gap-3 px-4 py-6 sm:px-6">
        <span className="grid size-10 place-items-center rounded-full bg-surface-2 text-muted-foreground">
          <Lock className="size-5" aria-hidden />
        </span>
        <div>
          <h3 className="text-title font-semibold">Your 1-year forecast unlocks after {f.monthsNeed} full months of finished jobs</h3>
          <p className="mt-1 max-w-prose text-body text-muted-foreground">
            It learns how fast you&apos;re growing, spots the revenue walls ahead (like needing a helper, then a crew), and shows when you&apos;re likely to break each one. Then the goal is to beat it.
          </p>
        </div>
        <div className="w-full max-w-xs">
          <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={f.monthsNeed} aria-valuenow={f.monthsHave} aria-label="Months of history">
            <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-small text-muted-foreground">
            {f.firstSale ? `${f.monthsHave} of ${f.monthsNeed} months so far` : "Starts counting from your first finished job"}
          </p>
        </div>
        {children && <div className="-mx-4 self-stretch sm:-mx-6">{children}</div>}
      </div>
    );
  }

  const past = f.past;
  const n = past.length;
  const labels = [...past.map((p) => p.key), ...f.months.map((m) => m.key)];
  const actual = [...past.map((p) => p.cents), ...f.months.map(() => null)];
  // The dashed line starts from the last real month so the two read as one line.
  const expected = [...past.map((_, i) => (i === n - 1 ? past[i].cents : null)), ...f.months.map((m) => m.expected)];
  const low = [...past.map((_, i) => (i === n - 1 ? past[i].cents : null)), ...f.months.map((m) => m.low)];
  const high = [...past.map((_, i) => (i === n - 1 ? past[i].cents : null)), ...f.months.map((m) => m.high)];
  const vsLast = f.lastYear > 0 ? Math.round((f.total.expected / f.lastYear - 1) * 100) : null;
  const next = f.barriers.find((b) => b.status === "next");
  const step = Math.ceil(labels.length / 6);
  const marks = f.barriers
    .filter((b) => b.expectedIn)
    .map((b) => {
      const i = labels.indexOf(b.expectedIn!);
      return { i: i, y: expected[i] ?? b.cents, label: `Breaks ${shortMoney(b.cents, currency)}/mo` };
    })
    .filter((m) => m.i >= 0);
  // The owner's own plan: hires and other changes are marked on the line; closed months sit at zero.
  for (const [j, m] of f.months.entries()) if (m.changes?.length) marks.push({ i: n + j, y: m.expected, label: m.changes.join(", ") });
  const closedCount = f.months.filter((m) => m.closed).length;
  const planned = f.months.reduce((a, m) => a + (m.changes?.length ?? 0), 0);

  return (
    <>
      <div className="grid gap-5 px-4 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div>
          <p className="text-small text-muted-foreground">
            Expected revenue · {monthName(f.months[0].key)} to {monthName(f.months[f.months.length - 1].key)}
          </p>
          <p className="money-figure mt-1 tabular">{formatMoney(f.total.expected, currency, { showCents: false })}</p>
          <p className="mt-2 text-small text-muted-foreground">
            Likely between {shortMoney(f.total.low, currency)} and {shortMoney(f.total.high, currency)}
            {vsLast !== null && (
              <>
                {" · "}
                <span className={cn("font-semibold", vsLast >= 0 ? "text-success" : "text-danger")}>
                  {vsLast >= 0 ? "+" : "−"}
                  {Math.abs(vsLast)}%
                </span>{" "}
                on the last 12 months ({shortMoney(f.lastYear, currency)})
              </>
            )}
          </p>
          <p className="mt-1 text-small text-muted-foreground">
            {f.fromWords ? "Built on the normal month you described, until three months of finished jobs are in Squall" : f.growth >= 0.003 ? `Growing about ${(f.growth * 100).toFixed(1)}% a month` : f.growth <= -0.003 ? `Shrinking about ${(Math.abs(f.growth) * 100).toFixed(1)}% a month` : "Holding steady"}
            {f.seasonal ? ", with your busy and slow seasons built in" : ai && !f.fromWords ? ", with the busy and slow months you described" : ""}.
            {f.newPlansCents > 0 && ` Includes ${shortMoney(f.newPlansCents, currency)} from service plans you'll sign at your current pace.`}
          </p>
          <p className="mt-1 text-small text-muted-foreground">
            {planned || closedCount
              ? [planned ? `${planned} planned change${planned === 1 ? "" : "s"}` : null, closedCount ? `closed ${closedCount} month${closedCount === 1 ? "" : "s"}` : null].filter(Boolean).join(" and ") + " included. "
              : "Planning a hire or closing for winter? "}
            <Link href="/settings/growth" className="font-medium text-primary underline-offset-4 hover:underline">
              {planned || closedCount ? "Edit your plan" : "Add it to your plan"}
            </Link>
          </p>
        </div>
        {f.thisMonth && !f.months[0].closed && <BeatIt pace={f.thisMonth} month={f.months[0].key} currency={currency} />}
      </div>

      <div className="px-4 pt-3 sm:px-6">
        <LineChart
          height="h-44 sm:h-56"
          divider={n}
          series={[
            { values: actual, kind: "solid" },
            { values: expected, kind: "dashed", band: { low, high } },
          ]}
          labels={labels.map((k, i) => (i % step === 0 ? monthName(k, { month: "short" }) : ""))}
          rules={f.barriers.map((b) => ({ y: b.cents, label: `${shortMoney(b.cents, currency)}/mo`, tone: b.status === "broken" ? "done" : b.status === "next" ? "next" : "later" }))}
          marks={marks}
          tip={(i) =>
            i < n
              ? { title: monthName(labels[i], { month: "long", year: "numeric" }), lines: [formatMoney(actual[i] ?? 0, currency, { showCents: false })] }
              : f.months[i - n]?.closed
                ? { title: monthName(labels[i], { month: "long", year: "numeric" }), lines: ["Closed", ...(f.months[i - n].changes ?? [])] }
                : { title: `${monthName(labels[i], { month: "long", year: "numeric" })} · expected`, lines: [formatMoney(expected[i] ?? 0, currency, { showCents: false }), `${shortMoney(low[i] ?? 0, currency)} – ${shortMoney(high[i] ?? 0, currency)}`, ...(f.months[i - n]?.changes ?? [])] }
          }
        />
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-primary" aria-hidden />Real</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-primary" aria-hidden />Expected</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-primary/15" aria-hidden />Likely range</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-warning" aria-hidden />Revenue wall</span>
        </p>
        <table className="sr-only">
          <caption>Revenue by month, real and expected</caption>
          <tbody>
            {labels.map((k, i) => (
              <tr key={k}>
                <th scope="row">{monthName(k, { month: "long", year: "numeric" })}</th>
                <td>{i < n ? formatMoney(actual[i] ?? 0, currency) : `${formatMoney(expected[i] ?? 0, currency)} expected`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {children}
      {f.barriers.length > 0 && (<>{/* The walls: the monthly revenue levels where service businesses stall until they add people. */}
      <div className="mt-4 border-t border-border px-4 py-4 sm:px-6">
        <h3 className="text-body font-semibold">Revenue walls</h3>
        <p className="mt-0.5 text-small text-muted-foreground">
          Growth usually stalls just under each one, then takes off once you push past it.{" "}
          <Link href="/settings/growth" className="font-medium text-primary underline-offset-4 hover:underline">
            Plan your goal
          </Link>
        </p>
        <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {f.barriers.map((b) => (
            <li key={b.cents} className={cn("flex gap-3 rounded-xl border p-3", b.status === "next" ? "border-warning/50 bg-warning-soft/40" : "border-border")}>
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", b.status === "broken" ? "bg-success-soft text-success" : b.status === "next" ? "bg-warning-soft text-warning" : "bg-surface-2 text-subtle-foreground")}>
                {b.status === "broken" ? <Check className="size-4" aria-hidden /> : <Flag className="size-4" aria-hidden />}
              </span>
              <span className="min-w-0 text-small">
                <span className="block font-semibold tabular">{shortMoney(b.cents, currency)} a month</span>
                <span className="block text-muted-foreground">{b.label}</span>
                <span className={cn("mt-0.5 block text-small font-medium", b.status === "broken" ? "text-success" : b.status === "next" ? "text-warning-text" : "text-subtle-foreground")}>
                  {b.status === "broken" ? `Broken in ${monthName(b.brokenIn!, { month: "long", year: "numeric" })}` : b.expectedIn === f.months[0].key ? "Breaking through it now. Hold it for three months to make it stick." : b.expectedIn ? `Expected to break in ${monthName(b.expectedIn, { month: "long", year: "numeric" })}` : b.status === "next" ? "Your next wall. Not reached this year at your current pace." : "Further out"}
                </span>
                {b.status === "next" && (
                  <span className="mt-1 block text-small">
                    To break it: {b.how.slice(0, 2).map((x) => x.charAt(0).toLowerCase() + x.slice(1)).join("; ")}.
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
        {next && !next.expectedIn && f.growth > 0 && (
          <p className="mt-3 text-small text-muted-foreground">Beating your forecast month after month is how you pull the {shortMoney(next.cents, currency)} wall into this year.</p>
        )}
      </div>
      </>)}
    </>
  );
}

/** The goal that's always set: beat what the forecast expected for this month. */
function BeatIt({ pace, month, currency }: { pace: NonNullable<RevenueForecast["thisMonth"]>; month: string; currency: string }) {
  const pct = pace.expected > 0 ? Math.min(100, Math.round((pace.soFar / pace.expected) * 100)) : 0;
  const ahead = Math.round(pace.ahead * 100);
  return (
    <div className="self-start rounded-2xl border border-border bg-surface-2/50 p-3.5">
      <p className="flex items-center gap-1.5 text-small font-semibold">
        <Target className="size-4 text-primary" aria-hidden /> Beat your forecast
      </p>
      <p className="mt-1 text-small text-muted-foreground">
        {monthName(month, { month: "long" })} is expected to bring in {formatMoney(pace.expected, currency, { showCents: false })}.
      </p>
      <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="This month against the forecast">
        <div className={cn("goal-fill h-full rounded-full", pace.beaten ? "bg-success" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-small">
        <span className="font-semibold tabular">{formatMoney(pace.soFar, currency, { showCents: false })}</span> <span className="text-muted-foreground">so far</span>
      </p>
      <p className={cn("mt-0.5 text-small font-medium", pace.early && !pace.beaten ? "text-muted-foreground" : pace.beaten || ahead >= 0 ? "text-success" : "text-danger")}>
        {pace.beaten ? "Forecast beaten. Everything from here is extra." : pace.early ? `${pct}% of the way there. Too early in the month to call the pace.` : ahead >= 0 ? `On pace for ${shortMoney(pace.pace, currency)}, ${ahead}% ahead` : `On pace for ${shortMoney(pace.pace, currency)}, ${Math.abs(ahead)}% behind`}
      </p>
    </div>
  );
}

/* ---------- Monthly goal ---------- */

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
      <form action={save} className="self-start rounded-2xl border border-border bg-surface-2/50 p-3 lg:w-64">
        <label htmlFor="goal" className="text-small font-medium">
          Monthly revenue goal
        </label>
        <div className="mt-2 flex gap-2">
          <input id="goal" name="goal" type="number" min={0} step={100} defaultValue={goal ? goal.cents / 100 : ""} placeholder="10000" className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-body tabular" autoFocus />
          <button disabled={pending} className="h-9 rounded-md bg-primary px-3 text-small font-medium text-primary-foreground">
            Save
          </button>
        </div>
      </form>
    ) : (
      <button type="button" onClick={() => setEditing(true)} className="flex items-center gap-3 self-start rounded-2xl border border-dashed border-border-strong p-3 text-left hover:bg-surface-2/60 lg:w-64">
        <Target className="size-5 text-primary" aria-hidden />
        <span className="text-small">
          <span className="block font-medium">Set a monthly goal</span>
          <span className="text-muted-foreground">Watch the ring fill as jobs finish.</span>
        </span>
      </button>
    );
  }
  if (!goal) return null;
  const pct = Math.min(100, Math.round((goal.monthRevenue / goal.cents) * 100));
  const left = Math.max(0, goal.cents - goal.monthRevenue);
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-3.5 self-start rounded-2xl border border-border bg-surface-2/50 p-3 lg:w-64">
      <svg viewBox="0 0 64 64" className="size-16 shrink-0 -rotate-90" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Goal progress">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" className="stroke-surface" />
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" strokeLinecap="round" className={cn("goal-ring", pct >= 100 ? "stroke-success" : "stroke-primary")} strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
        <text x="32" y="32" textAnchor="middle" dominantBaseline="central" className="rotate-90 fill-foreground text-lead font-semibold" style={{ transformOrigin: "32px 32px" }}>
          {pct}%
        </text>
      </svg>
      <div className="min-w-0 text-small">
        <p className="flex items-center gap-1 text-small font-medium">
          This month&apos;s goal
          {canSet && (
            <button type="button" onClick={() => setEditing(true)} aria-label="Change goal" className="rounded p-1 text-muted-foreground hover:bg-surface">
              <Pencil className="size-3.5" />
            </button>
          )}
        </p>
        <p className="text-muted-foreground tabular">
          {formatMoney(goal.monthRevenue, currency, { showCents: false })} of {formatMoney(goal.cents, currency, { showCents: false })}
        </p>
        <p className={cn("font-medium", pct >= 100 ? "text-success" : "text-muted-foreground")}>{pct >= 100 ? "Goal hit" : `${formatMoney(left, currency, { showCents: false })} to go`}</p>
      </div>
    </div>
  );
}

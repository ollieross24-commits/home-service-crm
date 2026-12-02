"use client";
import { useState } from "react";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

type Slice = { name: string; arrCents: number; count?: number };

const SERIES = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
  "var(--series-7)",
];

/** Folds anything past six slices into "Other" so colours never repeat. */
function fold(slices: Slice[]) {
  if (slices.length <= 7) return slices;
  const rest = slices.slice(6);
  return [
    ...slices.slice(0, 6),
    {
      name: "Other",
      arrCents: rest.reduce((s, r) => s + r.arrCents, 0),
      count: rest.reduce((s, r) => s + (r.count ?? 0), 0),
    },
  ];
}

/**
 * Donut of active plans by yearly value, switchable between cadence (biannual, tri-annual…) and service line.
 * Colour follows the name, so switching views never repaints a slice that's in both.
 */
export function PlanMix({
  cadence,
  service,
  currency,
  plans,
}: {
  cadence: Slice[];
  service: Slice[];
  currency: string;
  plans: number;
}) {
  const [view, setView] = useState<"cadence" | "service">("cadence");
  const [hover, setHover] = useState<number | null>(null);
  const slices = fold(view === "cadence" ? cadence : service);
  const total = slices.reduce((s, x) => s + x.arrCents, 0);
  const R = 70;
  const C = 2 * Math.PI * R;
  const GAP = slices.length > 1 ? 3 : 0;
  const lens = slices.map((s) => (total > 0 ? (s.arrCents / total) * C : 0));
  const arcs = slices.map((_, i) => ({
    i,
    dash: Math.max(0, lens[i] - GAP),
    offset: lens.slice(0, i).reduce((a, b) => a + b, 0),
    color: SERIES[i % SERIES.length],
  }));
  const focus = hover != null ? slices[hover] : null;
  return (
    <div>
      <div
        role="tablist"
        aria-label="Group plans by"
        className="mb-4 inline-flex rounded-lg bg-surface-2 p-0.5 text-[12.5px]"
      >
        {(
          [
            ["cadence", "Cadence"],
            ["service", "Service line"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={view === k}
            onClick={() => setView(k)}
            className={cn(
              "rounded-md px-3 py-1 font-medium",
              view === k
                ? "bg-surface shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      {total === 0 ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">
          No active plans yet.
        </p>
      ) : (
        <>
          <div className="relative mx-auto size-44">
            <svg
              viewBox="0 0 180 180"
              className="size-full -rotate-90"
              role="img"
              aria-label={`Plans by ${view === "cadence" ? "cadence" : "service line"}`}
            >
              <circle
                cx="90"
                cy="90"
                r={R}
                fill="none"
                stroke="var(--surface-2)"
                strokeWidth="18"
              />
              {arcs.map((a) => (
                <circle
                  key={a.i}
                  cx="90"
                  cy="90"
                  r={R}
                  fill="none"
                  stroke={a.color}
                  strokeWidth={hover === a.i ? 22 : 18}
                  strokeDasharray={`${a.dash} ${C - a.dash}`}
                  strokeDashoffset={-a.offset}
                  className="cursor-pointer transition-[stroke-width] duration-150"
                  onMouseEnter={() => setHover(a.i)}
                  onMouseLeave={() => setHover(null)}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <p className="text-[18px] font-semibold tabular">
                {formatMoney(focus ? focus.arrCents : total, currency, {
                  showCents: false,
                })}
              </p>
              <p className="max-w-28 truncate text-[11.5px] text-muted-foreground">
                {focus
                  ? focus.name
                  : `${plans} ${plans === 1 ? "plan" : "plans"} a year`}
              </p>
            </div>
          </div>
          <ul className="mt-4 space-y-1.5 text-[13px]">
            {slices.map((s, i) => (
              <li
                key={s.name}
                className={cn(
                  "flex items-center gap-2 rounded-md px-1.5 py-0.5",
                  hover === i && "bg-surface-2",
                )}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: SERIES[i % SERIES.length] }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">
                  {s.name}
                  {s.count != null && (
                    <span className="text-muted-foreground"> · {s.count}</span>
                  )}
                </span>
                <span className="w-10 text-right text-[12px] text-muted-foreground tabular">
                  {Math.round((s.arrCents / total) * 100)}%
                </span>
                <span className="w-20 text-right font-medium tabular">
                  {formatMoney(s.arrCents, currency, { showCents: false })}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

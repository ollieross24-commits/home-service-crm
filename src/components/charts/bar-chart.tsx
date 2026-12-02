"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";

const FORMATS = {
  moneyCompact: (v: number) => formatMoney(v, "CAD", { compact: true }),
  money: (v: number) => formatMoney(v),
  number: (v: number) => new Intl.NumberFormat("en-CA").format(v),
};

export type Bar = {
  key: string;
  label: string;
  value: number;
  tooltip: string;
};

/**
 * Single-series bar chart: one hue, thin bars with 4px rounded data-ends on the baseline,
 * 2px gaps, recessive gridlines, hover tooltip, and a screen-reader table.
 */
export function BarChart({
  bars,
  height = 160,
  valueFormat = "moneyCompact",
  ariaLabel,
  labelEvery = 1,
}: {
  bars: Bar[];
  height?: number;
  valueFormat?: keyof typeof FORMATS;
  ariaLabel: string;
  labelEvery?: number;
}) {
  const format = FORMATS[valueFormat];
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const ticks = [0, 0.5, 1].map((t) => t * max);
  return (
    <figure className="relative" aria-label={ariaLabel}>
      <div className="flex">
        <div
          className="relative w-12 shrink-0 text-right text-[10.5px] text-subtle-foreground"
          style={{ height }}
          aria-hidden
        >
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute right-2 -translate-y-1/2 tabular"
              style={{ top: height - (t / max) * height }}
            >
              {format(t)}
            </span>
          ))}
        </div>
        <div className="relative flex-1" style={{ height }}>
          {ticks.map((t) => (
            <div
              key={t}
              className="absolute inset-x-0 border-t border-border/70"
              style={{ top: height - (t / max) * height }}
              aria-hidden
            />
          ))}
          <div
            className="absolute inset-0 flex items-end gap-[2px]"
            onMouseLeave={() => setHover(null)}
          >
            {bars.map((b, i) => (
              <div
                key={b.key}
                className="flex h-full flex-1 items-end"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                tabIndex={0}
                aria-label={b.tooltip}
              >
                <div
                  className={cn(
                    "w-full rounded-t-[4px] bg-primary transition-opacity",
                    hover !== null && hover !== i && "opacity-55",
                  )}
                  style={{
                    height:
                      b.value > 0 ? Math.max(2, (b.value / max) * height) : 0,
                  }}
                />
              </div>
            ))}
          </div>
          {hover !== null && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-[12px] shadow-md"
              style={{
                left: `${((hover + 0.5) / bars.length) * 100}%`,
                bottom:
                  height +
                  4 -
                  Math.min(height, (bars[hover].value / max) * height),
              }}
            >
              {bars[hover].tooltip}
            </div>
          )}
        </div>
      </div>
      <div
        className="ml-12 mt-1 flex gap-[2px] text-[10.5px] text-subtle-foreground"
        aria-hidden
      >
        {bars.map((b, i) => (
          <span key={b.key} className="flex-1 truncate text-center">
            {i % labelEvery === 0 ? b.label : ""}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <tbody>
          {bars.map((b) => (
            <tr key={b.key}>
              <th>{b.label}</th>
              <td>{format(b.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

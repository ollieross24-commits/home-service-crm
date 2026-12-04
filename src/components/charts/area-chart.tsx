"use client";
import { useId, useState } from "react";
import { formatMoney } from "@/lib/money";

export type AreaPoint = { key: string; label: string; value: number };

/**
 * One series over time: a 2px line with a soft fill, recessive gridlines, a crosshair and tooltip on hover or focus,
 * and a hidden table for screen readers.
 */
export function AreaChart({
  points,
  height = 200,
  ariaLabel,
  currency = "CAD",
}: {
  points: AreaPoint[];
  height?: number;
  ariaLabel: string;
  currency?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  const W = 1000;
  const max = Math.max(1, ...points.map((p) => p.value)) * 1.08;
  const n = Math.max(1, points.length - 1);
  const x = (i: number) => (i / n) * W;
  const y = (v: number) => height - (v / max) * height;
  // smooth monotone-ish curve using midpoints
  const path = points
    .map((p, i) => {
      if (i === 0) return `M ${x(0)} ${y(p.value)}`;
      const px = x(i - 1);
      const py = y(points[i - 1].value);
      const cx = (px + x(i)) / 2;
      return `C ${cx} ${py}, ${cx} ${y(p.value)}, ${x(i)} ${y(p.value)}`;
    })
    .join(" ");
  const ticks = [0, 0.5, 1].map((t) => (t * max) / 1.08);
  const fmt = (v: number) => formatMoney(v, currency, { compact: true });
  const h = hover != null ? points[hover] : null;
  return (
    <figure aria-label={ariaLabel} className="relative">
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
              style={{ top: y(t) }}
            >
              {fmt(t)}
            </span>
          ))}
        </div>
        <div
          className="relative flex-1"
          style={{ height }}
          onMouseLeave={() => setHover(null)}
        >
          <svg
            viewBox={`0 0 ${W} ${height}`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            aria-hidden
          >
            <defs>
              <linearGradient id={`fill-${gid}`} x1="0" x2="0" y1="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--primary)"
                  stopOpacity="0.28"
                />
                <stop
                  offset="100%"
                  stopColor="var(--primary)"
                  stopOpacity="0"
                />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <line
                key={t}
                x1={0}
                x2={W}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--border)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {points.length > 1 && (
              <>
                <path
                  d={`${path} L ${x(points.length - 1)} ${height} L 0 ${height} Z`}
                  fill={`url(#fill-${gid})`}
                />
                <path
                  d={path}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </>
            )}
            {h && hover != null && (
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={0}
                y2={height}
                stroke="var(--border-strong)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {h && hover != null && (
            <span
              className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-primary"
              style={{ left: `${(x(hover) / W) * 100}%`, top: y(h.value) }}
              aria-hidden
            />
          )}
          <div className="absolute inset-0 flex">
            {points.map((p, i) => (
              <div
                key={p.key}
                className="h-full flex-1"
                tabIndex={0}
                aria-label={`${p.label}: ${formatMoney(p.value, currency)}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            ))}
          </div>
          {h && hover != null && (
            <div
              className="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-[12px] shadow-md"
              style={{
                left: `${Math.min(85, Math.max(8, (x(hover) / W) * 100))}%`,
                transform: "translate(-50%, -100%)",
              }}
            >
              <p className="text-muted-foreground">{h.label}</p>
              <p className="font-semibold tabular">
                {formatMoney(h.value, currency)}
              </p>
            </div>
          )}
        </div>
      </div>
      <div
        className="ml-12 mt-1.5 flex justify-between text-[10.5px] text-subtle-foreground"
        aria-hidden
      >
        {points.map((p, i) => {
          // Up to 12 points label every other one on phones; longer runs (daily data) label about six evenly.
          const step = Math.ceil(points.length / 6);
          const many = points.length > 12;
          const show = !many || i % step === 0 || i === points.length - 1;
          return (
            <span
              key={p.key}
              className={!many ? (i % 2 === 1 ? "hidden sm:inline" : undefined) : i === points.length - 1 ? "flex w-0 justify-end whitespace-nowrap" : "w-0 whitespace-nowrap"}
            >
              {show && (!many || i === points.length - 1 || points.length - 1 - i >= step / 2) ? p.label : ""}
            </span>
          );
        })}
      </div>
      <table className="sr-only">
        <tbody>
          {points.map((p) => (
            <tr key={p.key}>
              <th>{p.label}</th>
              <td>{formatMoney(p.value, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

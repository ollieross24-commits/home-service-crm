"use client";
import { useState } from "react";
import { axis } from "@/lib/outbound-reports";
import { cn } from "@/lib/utils";

export type Column = { key: string; label: string; short: string; value: number; extra?: string };

/** One measure over time as columns, with a clean axis, a tooltip on hover or arrow keys, and a table for screen readers. */
export function Columns({ rows, format, name, whole = true }: { rows: Column[]; format: (v: number) => string; name: string; whole?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const ticks = axis(Math.max(0, ...rows.map((r) => r.value)), whole);
  const top = ticks[ticks.length - 1];
  const every = Math.ceil(rows.length / 7);
  const h = at === null ? null : rows[at];
  return (
    <figure>
      <div className="flex">
        <div className="relative h-52 w-14 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-2.5 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
              {format(t)}
            </span>
          ))}
        </div>
        <div
          className="relative h-52 min-w-0 flex-1 touch-pan-y rounded-sm outline-offset-4"
          role="group"
          tabIndex={0}
          aria-label={`${name}. Use the left and right arrow keys to read each one.`}
          onPointerLeave={() => setAt(null)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setAt(Math.max(0, Math.min(rows.length - 1, Math.floor(((e.clientX - r.left) / r.width) * rows.length))));
          }}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            setAt((i) => (i === null ? (e.key === "ArrowRight" ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)))));
          }}
        >
          {ticks.map((t) => (
            <span key={t} className={cn("absolute inset-x-0 h-px", t ? "bg-border" : "bg-border-strong")} style={{ bottom: `${(t / top) * 100}%` }} aria-hidden />
          ))}
          <div className="absolute inset-0 flex items-end" aria-hidden>
            {rows.map((r, i) => (
              <div key={r.key} className="flex h-full min-w-0 flex-1 items-end justify-center px-px">
                {r.value > 0 && <div className={cn("w-[70%] max-w-6 rounded-t-[4px] bg-primary transition-opacity duration-100", at !== null && at !== i && "opacity-45")} style={{ height: `max(3px, ${(r.value / top) * 100}%)` }} />}
              </div>
            ))}
          </div>
          {h && at !== null && (
            <div className={cn("pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-md border border-border bg-surface px-3 py-2 text-[13px] shadow-md", at >= rows.length / 2 ? "-translate-x-full" : "")} style={{ left: `calc(${((at + 0.5) / rows.length) * 100}% ${at >= rows.length / 2 ? "- 14px" : "+ 14px"})` }} role="status">
              <p className="text-muted-foreground">{h.label}</p>
              <p className="font-semibold tabular-nums">{format(h.value)}</p>
              {h.extra && <p className="text-[12.5px] text-muted-foreground">{h.extra}</p>}
            </div>
          )}
        </div>
      </div>
      <div className="ml-14 mt-2 flex text-[12px] text-muted-foreground" aria-hidden>
        {rows.map((r, i) => (
          <span key={r.key} className="flex w-0 flex-1 justify-center whitespace-nowrap">
            {i % every === Math.floor(every / 2) ? r.short : ""}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{name}</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.label}</th>
              <td>{[format(r.value), r.extra].filter(Boolean).join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Named amounts next to each other. The number is at the end of its bar, and a note can sit under the name. */
export function Bars({ rows }: { rows: { name: string; note?: string; value: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[minmax(7.5rem,11rem)_minmax(0,1fr)] items-center gap-4">
          <span className="min-w-0">
            <span className="line-clamp-2 break-words text-[13.5px] leading-5" title={r.name}>{r.name}</span>
            {r.note && <span className="block text-[12.5px] leading-4 text-muted-foreground">{r.note}</span>}
          </span>
          <span className="flex items-center gap-2.5">
            <span className="flex min-w-0 flex-1 items-center gap-2.5">
              {r.value > 0 && <span className="h-4 min-w-1 rounded-r-[4px] bg-primary" style={{ width: `calc(${(r.value / top) * 100}% - ${(r.value / top) * 3}rem)` }} aria-hidden />}
              <span className="text-[13.5px] font-medium tabular-nums">{r.value.toLocaleString("en-CA")}</span>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

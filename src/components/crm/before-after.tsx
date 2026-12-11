"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { BaLayout } from "@/lib/before-after";

/** Photo URLs for one comparison. */
export type BaUrls = { before: string; after: string };

/* eslint-disable @next/next/no-img-element */

function Tag({ children, className }: { children: string; className?: string }) {
  return <span className={cn("absolute rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white", className)}>{children}</span>;
}

function SideBySide({ p }: { p: BaUrls }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {(["before", "after"] as const).map((k) => (
        <figure key={k} className="relative overflow-hidden rounded-lg bg-[#e5e7eb]">
          <img src={p[k]} alt={k === "before" ? "Before" : "After"} className="aspect-[4/3] w-full object-cover" />
          <Tag className="left-2 top-2">{k}</Tag>
        </figure>
      ))}
    </div>
  );
}

function Stacked({ p }: { p: BaUrls }) {
  return (
    <div className="space-y-2">
      {(["before", "after"] as const).map((k) => (
        <figure key={k} className="relative overflow-hidden rounded-lg bg-[#e5e7eb]">
          <img src={p[k]} alt={k === "before" ? "Before" : "After"} className="aspect-[16/9] w-full object-cover" />
          <Tag className="left-2 top-2">{k}</Tag>
        </figure>
      ))}
    </div>
  );
}

function Polaroid({ p }: { p: BaUrls }) {
  return (
    <div className="grid grid-cols-2 gap-3 px-1 py-2 sm:gap-6 sm:px-4">
      {(["before", "after"] as const).map((k, i) => (
        <figure key={k} className={cn("bg-white p-2 pb-1 shadow-[0_6px_18px_rgba(0,0,0,.22)] sm:p-3 sm:pb-2", i === 0 ? "-rotate-2" : "rotate-2")}>
          <img src={p[k]} alt={k === "before" ? "Before" : "After"} className="aspect-square w-full object-cover" />
          <figcaption className="py-1.5 text-center font-serif text-[15px] italic text-[#374151] sm:py-2.5 sm:text-[18px]">{k === "before" ? "Before" : "After"}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function Diagonal({ p }: { p: BaUrls }) {
  return (
    <figure className="relative aspect-[4/3] overflow-hidden rounded-lg bg-[#e5e7eb]">
      <img src={p.before} alt="Before" className="absolute inset-0 size-full object-cover" />
      <img src={p.after} alt="After" className="absolute inset-0 size-full object-cover" style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }} />
      <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <line x1="100" y1="0" x2="0" y2="100" stroke="#fff" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
      <Tag className="left-2 top-2">Before</Tag>
      <Tag className="bottom-2 right-2">After</Tag>
    </figure>
  );
}

function Filmstrip({ p }: { p: BaUrls }) {
  const holes = "bg-[radial-gradient(circle,#f3f4f6_38%,transparent_42%)] bg-[length:18px_10px] bg-repeat-x";
  return (
    <div className="rounded-md bg-[#111827] px-2 py-1.5 shadow-sm">
      <div className={cn("h-2.5 opacity-70", holes)} aria-hidden />
      <div className="grid grid-cols-2 gap-2 py-1.5">
        {(["before", "after"] as const).map((k) => (
          <figure key={k} className="relative overflow-hidden rounded-sm bg-black">
            <img src={p[k]} alt={k === "before" ? "Before" : "After"} className="aspect-[3/2] w-full object-cover" />
            <Tag className="bottom-1.5 left-1.5">{k}</Tag>
          </figure>
        ))}
      </div>
      <div className={cn("h-2.5 opacity-70", holes)} aria-hidden />
    </div>
  );
}

function Slider({ p }: { p: BaUrls }) {
  const [at, setAt] = useState(50);
  return (
    <>
      <figure className="relative aspect-[4/3] select-none overflow-hidden rounded-lg bg-[#e5e7eb] print:hidden">
        <img src={p.after} alt="After" className="absolute inset-0 size-full object-cover" draggable={false} />
        <img src={p.before} alt="Before" className="absolute inset-0 size-full object-cover" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} draggable={false} />
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_6px_rgba(0,0,0,.5)]" style={{ left: `${at}%` }}>
          <span className="absolute left-1/2 top-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[13px] font-bold text-[#111827] shadow-md" aria-hidden>
            ‹ ›
          </span>
        </div>
        <Tag className="left-2 top-2">Before</Tag>
        <Tag className="right-2 top-2">After</Tag>
        <input
          type="range"
          min={0}
          max={100}
          value={at}
          onChange={(e) => setAt(Number(e.target.value))}
          aria-label="Drag to compare the before and after photos"
          className="absolute inset-0 size-full cursor-ew-resize opacity-0"
        />
      </figure>
      {/* A slider doesn't print, so on paper it's the two photos side by side. */}
      <div className="hidden print:block">
        <SideBySide p={p} />
      </div>
    </>
  );
}

const VIEWS: Record<BaLayout, (props: { p: BaUrls }) => React.ReactElement> = {
  side_by_side: SideBySide,
  slider: Slider,
  stacked: Stacked,
  polaroid: Polaroid,
  diagonal: Diagonal,
  filmstrip: Filmstrip,
};

/** One or more before and after comparisons, in the look the business picked. */
export function BeforeAfter({ pairs, layout, className }: { pairs: BaUrls[]; layout: BaLayout; className?: string }) {
  const View = VIEWS[layout];
  return (
    <div className={cn("space-y-4", className)}>
      {pairs.map((p, i) => (
        <div key={`${p.before}-${p.after}-${i}`} className="break-inside-avoid">
          <View p={p} />
        </div>
      ))}
    </div>
  );
}

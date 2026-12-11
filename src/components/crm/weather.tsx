import type { ReactNode } from "react";
import { Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudRain, CloudSnow, CloudSun, Sun, Wind, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { degLabel, isWetKind, mmLabel, summaryLine, WET_MM, type WxKind, type WxLevel, type WxSummary, type WxView } from "@/lib/weather";

const ICONS: Record<WxKind, LucideIcon> = {
  clear: Sun,
  fair: CloudSun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  sleet: CloudHail,
  snow: CloudSnow,
  thunder: CloudLightning,
};

/** Sunny skies in the warning amber, wet ones in the info blue, grey skies muted. */
const ICON_TONE: Record<WxKind, string> = {
  clear: "text-warning",
  fair: "text-warning",
  partly: "text-warning",
  cloudy: "text-muted-foreground",
  fog: "text-muted-foreground",
  drizzle: "text-info",
  rain: "text-info",
  sleet: "text-info",
  snow: "text-info",
  thunder: "text-info",
};

export function WxIcon({ kind, className, plain }: { kind: WxKind; className?: string; plain?: boolean }) {
  const Icon = ICONS[kind] ?? Cloud;
  return <Icon className={cn("size-4 shrink-0", !plain && ICON_TONE[kind], className)} aria-hidden />;
}

/** Chip and row colours for a verdict. "ok" stays quiet. */
export const WX_TONE: Record<WxLevel, string> = {
  ok: "border border-border bg-surface-2 text-muted-foreground",
  watch: "bg-warning-soft text-[color:oklch(0.5_0.12_60)] dark:text-warning",
  bad: "bg-danger-soft text-danger",
};

const wet = (s: WxSummary) => s.mm >= 0.1 && (isWetKind(s.sky.kind) || s.mm >= WET_MM);

/** Everything a chip shows, in words, for screen readers and the hover tip. */
export function wxWords(v: WxView): string {
  const s = v.summary;
  const temps = s.hi != null ? (s.lo != null && Math.round(s.lo) !== Math.round(s.hi) ? `${degLabel(s.lo)} to ${degLabel(s.hi)}` : degLabel(s.hi)) : null;
  const head = [summaryLine(s), temps].filter(Boolean).join(", ");
  if (v.verdict.level === "bad") return `${head}. Probably not a good time to work outside: ${v.verdict.reasons.join(", ")}.`;
  if (v.verdict.level === "watch") return `${head}. Keep an eye on it: ${v.verdict.reasons.join(", ")}.`;
  return head;
}

/**
 * A small forecast pill for a job or a day: icon and high, plus the rain when there's any. Red when the weather
 * will probably stop the work, amber when it's close.
 */
export function WxChip({ view, label, small, className }: { view: WxView; label?: boolean; small?: boolean; className?: string }) {
  const s = view.summary;
  const words = wxWords(view);
  // When wind is what makes it a problem, say so; otherwise the chip stays short. A small chip shows rain or wind, not both.
  const windy = view.verdict.level !== "ok" && s.wind != null && view.verdict.reasons.some((r) => r.startsWith("Wind")) && !(small && wet(s));
  return (
    <span
      title={words}
      className={cn(
        "inline-flex shrink-0 items-center rounded-full font-medium whitespace-nowrap",
        small ? "h-[18px] gap-0.5 px-1.5 text-[11px]" : "h-[22px] gap-1 px-2 text-[12px]",
        WX_TONE[view.verdict.level],
        className,
      )}
    >
      <WxIcon kind={s.sky.kind} className={small ? "size-3" : "size-3.5"} plain={view.verdict.level !== "ok"} />
      <span aria-hidden className={cn("flex items-center tabular", small ? "gap-0.5" : "gap-1")}>
        {label && <span className="font-medium">{s.sky.label}</span>}
        {s.hi != null && <span>{degLabel(s.hi)}</span>}
        {wet(s) && <span>{mmLabel(s.mm)}</span>}
        {windy && (
          <span className="flex items-center gap-0.5">
            <Wind className="size-3" />
            {Math.round(s.wind!)}
          </span>
        )}
      </span>
      <span className="sr-only">{words}</span>
    </span>
  );
}

/**
 * The forecast icon in a small solid circle, for tight spots like a calendar block or a month cell: red when the
 * weather will probably stop the work, amber when it's close.
 */
export function WxBadge({ view, className }: { view: WxView; className?: string }) {
  const level = view.verdict.level;
  const words = wxWords(view);
  return (
    <span
      title={words}
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-full shadow-sm",
        level === "bad" ? "bg-danger text-surface" : level === "watch" ? "bg-warning text-surface" : "bg-surface",
        className,
      )}
    >
      <WxIcon kind={view.summary.sky.kind} plain={level !== "ok"} className="size-3" />
      <span className="sr-only">{words}</span>
    </span>
  );
}

/** The "probably not" line under a booking or a job. */
export function WxWarning({ view, className, children }: { view: WxView; className?: string; children?: ReactNode }) {
  if (view.verdict.level === "ok") return null;
  const bad = view.verdict.level === "bad";
  return (
    <div role={bad ? "alert" : undefined} className={cn("flex items-start gap-2 rounded-md px-3 py-2 text-[13px]", WX_TONE[view.verdict.level], "border-0", className)}>
      <WxIcon kind={view.summary.sky.kind} plain className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{bad ? "Probably not a good time to work outside" : "Weather to keep an eye on"}</p>
        <p className="opacity-90">{view.verdict.reasons.join(" · ")}</p>
        {children}
      </div>
    </div>
  );
}

/** MET Norway's forecasts are free to use with credit (CC BY 4.0). */
export function WxCredit({ className }: { className?: string }) {
  return (
    <a href="https://www.met.no/en" target="_blank" rel="noreferrer" className={cn("text-[11.5px] text-muted-foreground hover:underline", className)}>
      Forecast by MET Norway
    </a>
  );
}

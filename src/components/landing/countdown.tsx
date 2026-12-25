"use client";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

const every = (tick: () => void) => {
  const t = setInterval(tick, 1000);
  return () => clearInterval(t);
};
const now = () => Math.floor(Date.now() / 1000);
/** Seconds since 1970, or null on the server, where nobody's clock is running yet. */
const useNow = () => useSyncExternalStore<number | null>(every, now, () => null);

/**
 * The time left until one fixed moment, the same for everybody. It never starts over for a new visitor. The date itself
 * is always written out, for people who can't see the numbers move and for when scripts are off.
 */
export function Countdown({ until, timezone, done, face, heading, className, preview }: { until: string; timezone: string; /** Shown once it's over. Empty: the whole section goes away. */ done: string; face: string; heading: React.ReactNode; className?: string; preview?: boolean }) {
  const at = useNow();
  const left = at === null ? null : Math.floor(new Date(until).getTime() / 1000) - at;
  if (left !== null && left <= 0)
    return done ? (
      <section className={className}>
        <p className="max-w-[46ch] whitespace-pre-wrap text-[19px] font-medium leading-relaxed">{done}</p>
      </section>
    ) : preview ? (
      <section className={className}>
        <p className="rounded-lg border border-dashed border-border-strong px-5 py-6 text-[15px] text-muted-foreground">This countdown is over, so visitors don&apos;t see it.</p>
      </section>
    ) : null;
  const parts = [
    ["Days", Math.floor((left ?? 0) / 86_400)],
    ["Hours", Math.floor((left ?? 0) / 3600) % 24],
    ["Minutes", Math.floor((left ?? 0) / 60) % 60],
    ["Seconds", (left ?? 0) % 60],
  ] as const;
  return (
    <section className={className}>
      {heading}
      <div aria-hidden className="mt-5 flex gap-6 @3xl:gap-10">
        {parts.map(([name, n]) => (
          <div key={name} className="min-w-[2ch]">
            <span className={cn(face, "block text-[40px] leading-none tabular-nums text-[var(--page-ink)] @3xl:text-[60px]")}>{left === null ? "--" : name === "Days" ? n : String(n).padStart(2, "0")}</span>
            <span className="mt-2 block text-[14px] text-muted-foreground">{name}</span>
          </div>
        ))}
      </div>
      <p className="mt-5 text-[16px] text-muted-foreground">
        Until <time dateTime={until} suppressHydrationWarning>{new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone, timeZoneName: "short" }).format(new Date(until))}</time>
      </p>
    </section>
  );
}

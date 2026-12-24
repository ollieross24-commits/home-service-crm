import Link from "next/link";
import { Check, Lock } from "lucide-react";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type OutlineLesson = { id: string; title: string; minutes: number | null; quiz: boolean; preview: boolean; done?: boolean; lock?: { kind: "date"; opensAt: string } | { kind: "order"; after: string } | null };
export type OutlineSection = { id: string; title: string; lessons: OutlineLesson[] };

const about = (l: OutlineLesson) => [l.minutes ? `${l.minutes} min` : null, l.quiz ? "Quiz" : null].filter(Boolean).join(", ");

/**
 * Every lesson in order, joined by a line that fills in as they're done. The numbers run through the whole course,
 * because the order matters.
 */
export function Outline({ sections, tz, href, current, small }: { sections: OutlineSection[]; tz: string; href: (l: OutlineLesson) => string | null; current?: string; small?: boolean }) {
  const all = sections.flatMap((s) => s.lessons);
  return (
    <div className={small ? "space-y-6" : "space-y-9"}>
      {sections.map((s) => (
        <section key={s.id}>
          {s.title && <h2 className={cn("mb-3 font-semibold", small ? "text-[14px]" : "text-[18px]")}>{s.title}</h2>}
          <ol>
            {s.lessons.map((l, i) => {
              const at = all.indexOf(l) + 1;
              const to = l.lock ? null : href(l);
              const here = l.id === current;
              const next = all[at];
              const note = l.lock?.kind === "date" ? `Opens ${formatInTz(l.lock.opensAt, tz, "MMMM d")}` : l.lock?.kind === "order" ? `After "${l.lock.after}"` : about(l);
              const line = (
                <>
                  <span className={cn("relative z-10 grid shrink-0 place-items-center rounded-full border text-[13px] tabular-nums", small ? "size-7" : "size-9", l.done ? "border-primary bg-primary text-primary-foreground" : here ? "border-primary bg-background font-semibold text-[var(--page-ink)]" : "border-border-strong bg-background text-muted-foreground")}>
                    {l.done ? <Check className="size-4" aria-hidden /> : l.lock ? <Lock className="size-3.5" aria-hidden /> : at}
                  </span>
                  <span className={cn("min-w-0 flex-1", small ? "pt-1" : "pt-1.5")}>
                    <span className={cn("block break-words", small ? "text-[14px] leading-5" : "text-[16.5px] leading-6", (here || !small) && !l.lock && "font-medium", l.lock && "text-muted-foreground")}>{l.title}</span>
                    {(note || (l.preview && l.done === undefined && to)) && <span className="block text-[13.5px] text-muted-foreground">{[l.preview && l.done === undefined && to ? "Read it now" : null, note].filter(Boolean).join(", ")}</span>}
                    {l.done && <span className="sr-only">Done</span>}
                  </span>
                </>
              );
              const row = cn("relative flex items-start gap-3.5 rounded-md", small ? "pb-4" : "pb-6");
              return (
                <li key={l.id} className="relative">
                  {i < s.lessons.length - 1 && <span aria-hidden className={cn("absolute bottom-0 top-0 w-px", small ? "left-3.5" : "left-[18px]", l.done && next?.done ? "bg-primary" : "bg-border-strong")} />}
                  {to ? (
                    <Link href={to} prefetch={false} aria-current={here ? "page" : undefined} className={cn(row, "hover:[&_span.block:first-child]:underline")}>
                      {line}
                    </Link>
                  ) : (
                    <div className={row}>{line}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

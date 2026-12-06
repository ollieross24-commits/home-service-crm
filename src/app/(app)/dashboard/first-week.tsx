import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { FirstWeekStep } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import { HideFirstWeek } from "./hide-first-week";

type Extra = { label: string; href: string; done: boolean };

/**
 * A new owner's first five things, in the order that gets them to what they signed up for. The next one is open with
 * a button; finished ones tick off. Once they're all done, only the leftover settings remain as small links.
 */
export function FirstWeek({ steps, extras }: { steps: FirstWeekStep[]; extras: Extra[] }) {
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  const leftovers = extras.filter((e) => !e.done);

  if (!next) {
    if (!leftovers.length) return null;
    return (
      <Card className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4 text-[13.5px]">
        <span className="font-medium">A few extras left:</span>
        {leftovers.map((e) => (
          <Link key={e.label} href={e.href} className="text-primary hover:underline">
            {e.label}
          </Link>
        ))}
      </Card>
    );
  }

  return (
    <Card data-tour="first-week" className="overflow-hidden">
      <div className="flex items-start justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold tracking-tight">Your first week</h2>
          <p className="text-[13.5px] text-muted-foreground">{done === 0 ? `${steps.length} steps to get going. Start with the first one.` : `${done} of ${steps.length} done.`}</p>
        </div>
        <HideFirstWeek />
      </div>
      <ol className="border-t border-border">
        {steps.map((s, i) => {
          const isNext = s === next;
          return (
            <li key={s.key} className={cn("border-b border-border last:border-b-0", isNext && "bg-primary-soft/40")}>
              {isNext ? (
                <div className="flex gap-3 p-4 sm:px-5">
                  <StepDot n={i + 1} state="next" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{s.title}</p>
                    <p className="mt-0.5 text-[13.5px] text-muted-foreground">{s.why}</p>
                    <Button asChild size="sm" className="mt-3">
                      <Link href={s.href}>{s.action}</Link>
                    </Button>
                  </div>
                </div>
              ) : (
                <Link href={s.href} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2/60 sm:px-5">
                  <StepDot n={i + 1} state={s.done ? "done" : "todo"} />
                  <span className={cn("flex-1 text-[14px]", s.done && "text-muted-foreground line-through decoration-border-strong")}>{s.title}</span>
                  {!s.done && <ChevronRight className="size-4 text-subtle-foreground" aria-hidden />}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
      {leftovers.length > 0 && (
        <p className="flex flex-wrap gap-x-3 gap-y-1 border-t border-border bg-surface-2/40 px-4 py-3 text-[12.5px] text-muted-foreground sm:px-5">
          <span>Later:</span>
          {leftovers.map((e) => (
            <Link key={e.label} href={e.href} className="hover:text-foreground hover:underline">
              {e.label}
            </Link>
          ))}
        </p>
      )}
    </Card>
  );
}

function StepDot({ n, state }: { n: number; state: "done" | "next" | "todo" }) {
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full text-[12.5px] font-semibold",
        state === "done" && "bg-success text-white",
        state === "next" && "bg-primary text-primary-foreground",
        state === "todo" && "border border-border-strong text-muted-foreground",
      )}
    >
      {state === "done" ? <Check className="size-4" strokeWidth={3} aria-label="Done" /> : n}
    </span>
  );
}

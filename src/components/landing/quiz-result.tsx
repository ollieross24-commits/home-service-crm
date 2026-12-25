"use client";
import { useEffect, useRef } from "react";
import type { ShownResult } from "@/lib/landing-pages";
import { cn } from "@/lib/utils";

/** What a quiz ends with. It takes the place of the questions, so it's brought into view and read out. */
export function QuizResultView({ result, face, preview }: { result: ShownResult; /** The page's own headline face. */ face?: string; preview?: boolean }) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (preview) return;
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: "nearest" });
  }, [preview]);
  const { points, button } = result;
  // Inside another website's frame, the place it goes to may not want to be shown there.
  const framed = !preview && window.parent !== window;
  return (
    <div ref={top} tabIndex={-1} role="group" aria-label="Your result" className="scroll-mt-6 outline-none">
      {points && (
        <div className="mb-6">
          <p className="flex items-baseline gap-2">
            <span className={cn(face, "text-[56px] leading-none tabular-nums text-[var(--page-ink)]")}>{points.got}</span>
            <span className="text-[15.5px] text-muted-foreground">out of {points.most} points</span>
          </p>
          <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-border">
            <div className="h-full rounded-full bg-[var(--page-ink)]" style={{ width: `${Math.min(100, (points.got / points.most) * 100)}%` }} />
          </div>
        </div>
      )}
      <h2 className={cn(face, "text-balance break-words", face ? "text-[30px] leading-[1.05]" : "text-[24px] font-semibold leading-tight")}>{result.title}</h2>
      {result.body && <p className="mt-3 whitespace-pre-wrap break-words text-[16px] leading-relaxed text-muted-foreground">{result.body}</p>}
      {button && (
        <a href={button.go} target={framed ? "_blank" : undefined} rel="noopener noreferrer" className="mt-6 flex min-h-12 items-center justify-center rounded-md bg-primary px-5 py-2.5 text-center text-[16px] font-medium text-primary-foreground hover:opacity-90">
          {button.label}
        </a>
      )}
    </div>
  );
}

"use client";
import { useMemo, useState, useTransition } from "react";
import { Compass } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { diagnose, QUESTIONS, type DiagnosisFacts } from "@/lib/bottlenecks";
import { cn } from "@/lib/utils";
import { saveGrowthAnswersAction } from "./actions";

/** A few plain questions about how the business runs. The answers, and the numbers behind the goal, point at what is holding it back. */
export function BottleneckQuiz({ saved, facts, canEdit }: { saved: Record<string, string>; facts: DiagnosisFacts; canEdit: boolean }) {
  const [answers, setAnswers] = useState<Record<string, string>>(saved);
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState(Object.keys(saved).length === 0);
  const [pending, start] = useTransition();
  const answered = QUESTIONS.filter((q) => answers[q.key]).length;
  const found = useMemo(() => diagnose(answers, facts), [answers, facts]);

  const save = () =>
    start(async () => {
      const r = await saveGrowthAnswersAction(answers);
      if (r.ok) setDirty(false);
      else toast.error(r.message ?? "Couldn't save");
    });

  return (
    <div className="rounded-xl border border-border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[14px] font-semibold">
          <Compass className="size-4 text-primary" aria-hidden /> What&apos;s really holding you back?
        </h3>
        <button type="button" onClick={() => setOpen((o) => !o)} className="text-[13px] font-medium text-primary hover:underline">
          {open ? "Hide questions" : answered ? "Change my answers" : "Answer a few questions"}
        </button>
      </div>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">Two businesses at the same revenue get stuck for different reasons. Answer {QUESTIONS.length} quick questions and Squall points at yours.</p>

      {answered > 0 && (
        <div className="mt-4">
          {found.length === 0 ? (
            <p className="text-[13.5px]">
              {answered < QUESTIONS.length ? "Nothing stands out yet. Answer the rest and check again." : "Nothing here points at a clear bottleneck. Keep an eye on your close rate and how far ahead you're booked."}
            </p>
          ) : (
            <ul className="space-y-3">
              {found.slice(0, 3).map((d, i) => (
                <li key={d.area} className={cn("rounded-xl border p-3.5", i === 0 ? "border-warning/50 bg-warning-soft/40" : "border-border")}>
                  <p className="text-[14px] font-semibold">
                    {i === 0 ? "Biggest: " : `${i + 1}. `}
                    {d.title}
                  </p>
                  <p className="text-[12.5px] text-muted-foreground">{d.sub}</p>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[12.5px] text-muted-foreground">
                    {d.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[12.5px] font-medium">What helps</p>
                  <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[13px]">
                    {d.actions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {open && (
        <ol className="mt-3 space-y-4">
          {QUESTIONS.map((q, n) => (
            <li key={q.key}>
              <p className="text-[13.5px] font-medium">
                {n + 1}. {q.ask}
              </p>
              <p className="text-[12px] text-muted-foreground">{q.why}</p>
              <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label={q.ask}>
                {q.options.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={answers[q.key] === o.value}
                    disabled={!canEdit}
                    onClick={() => {
                      setAnswers((a) => ({ ...a, [q.key]: o.value }));
                      setDirty(true);
                    }}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:opacity-60",
                      answers[q.key] === o.value ? "border-primary bg-primary-soft text-foreground" : "border-border text-muted-foreground hover:border-primary/50",
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ol>
      )}

      {canEdit && dirty && (
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="secondary" loading={pending} onClick={save}>
            Save my answers
          </Button>
        </div>
      )}
    </div>
  );
}

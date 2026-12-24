"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { LearnerQuestion } from "@/lib/courses";
import { cn } from "@/lib/utils";
import { answerQuizAction, finishLessonAction, seenAction } from "../../actions";

/** Says the page is really on screen. A link preview in a text message never runs this. */
export function Seen({ token }: { token: string }) {
  useEffect(() => void seenAction(token), [token]);
  return null;
}

export const BackToSquall = () => (
  <Link href="/training" prefetch={false} className="shrink-0 text-[14.5px] text-muted-foreground underline underline-offset-4 hover:text-foreground">
    Back to Squall
  </Link>
);

const Problem = ({ children }: { children: string }) => (
  <p role="alert" className="mt-4 rounded-md bg-danger-soft px-3 py-2 text-[14.5px] text-danger">
    {children}
  </p>
);

type Done = { next: string | null; finished: boolean; certificate: boolean };
const after = (base: string, d: Done) => (d.finished && d.certificate ? `${base}/certificate` : d.next ? `${base}/${d.next}` : base);

export function DoneButton({ token, lessonId }: { token: string; lessonId: string }) {
  const router = useRouter();
  const [pending, go] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <Button
        size="lg"
        loading={pending}
        onClick={() =>
          go(async () => {
            const r = await finishLessonAction(token, lessonId);
            if (r.ok) router.push(after(`/learn/c/${token}`, r.data as Done));
            else setProblem(r.message ?? "That didn't save. Try again.");
          })
        }
      >
        <Check /> Done, go on
      </Button>
      {problem && <Problem>{problem}</Problem>}
    </>
  );
}

type Answer = { id: string; correct: number; why: string };
type Graded = Done & { percent: number; passed: boolean; wrong: string[]; passPercent: number; answers: Answer[] | null };

export function Quiz({ token, lessonId, questions, passPercent, passed, score, answers }: { token: string; lessonId: string; questions: LearnerQuestion[]; passPercent: number; passed: boolean; score: number | null; answers: Answer[] | null }) {
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [result, setResult] = useState<Graded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, go] = useTransition();
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) said.current?.focus();
  }, [result]);
  const right = result?.answers ?? answers;
  const done = passed || !!result?.passed;
  const shown = result?.percent ?? score;
  return (
    <section aria-labelledby="quiz" className="mt-12 max-w-[68ch] border-t border-border pt-8">
      <h2 id="quiz" className="text-[20px] font-semibold">Quiz</h2>
      {!done && <p className="mt-1 text-[15px] text-muted-foreground">{passPercent === 100 ? "Get every question right" : `Get ${passPercent}% right`} to finish this lesson. You can try as often as you like.</p>}
      <form
        className="mt-6 space-y-8"
        onSubmit={(e) => {
          e.preventDefault();
          if (questions.some((q) => picked[q.id] === undefined)) return setProblem("Answer every question first.");
          setProblem(null);
          go(async () => {
            const r = await answerQuizAction(token, lessonId, picked);
            if (r.ok) setResult(r.data as Graded);
            else setProblem(r.message ?? "That didn't go through. Try again.");
          });
        }}
      >
        {questions.map((q, n) => {
          const a = right?.find((x) => x.id === q.id);
          const missed = !done && result?.wrong.includes(q.id);
          return (
            <fieldset key={q.id} disabled={done || pending} className="min-w-0">
              <legend className="mb-3 text-[17px] font-medium">
                {n + 1}. {q.q}
              </legend>
              <div className="space-y-2">
                {q.options.map((o, i) => {
                  const correct = done && a?.correct === i;
                  return (
                    <label key={i} className={cn("flex min-h-12 items-center gap-3 rounded-md border px-4 py-2.5 text-[16px]", correct ? "border-primary bg-surface-2" : picked[q.id] === i ? "border-foreground" : "border-border-strong", !done && "cursor-pointer hover:border-foreground")}>
                      <input
                        type="radio"
                        name={q.id}
                        checked={done && a ? a.correct === i : picked[q.id] === i}
                        onChange={() => {
                          setPicked((x) => ({ ...x, [q.id]: i }));
                          setResult((r) => (r ? { ...r, wrong: r.wrong.filter((w) => w !== q.id) } : r));
                        }}
                        className="size-[18px] shrink-0 accent-[var(--primary)]"
                      />
                      <span className="min-w-0 flex-1 break-words">{o}</span>
                      {correct && <Check className="size-5 shrink-0 text-[var(--page-ink)]" aria-label="Right answer" />}
                    </label>
                  );
                })}
              </div>
              {missed && (
                <p className="mt-2 flex items-center gap-1.5 text-[14.5px] text-danger">
                  <X className="size-4" aria-hidden /> Not right yet
                </p>
              )}
              {done && a?.why && <p className="mt-2.5 text-[15px] text-muted-foreground">{a.why}</p>}
            </fieldset>
          );
        })}
        {problem && <Problem>{problem}</Problem>}
        <div ref={said} tabIndex={-1} className="outline-none" aria-live="polite">
          {result && !done && <p className="mb-4 text-[16px]">You got {result.percent}% right. {result.wrong.length ? "Change the ones that are marked and check again." : ""}</p>}
          {done && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <p className="text-[17px] font-medium">Passed{shown !== null ? ` with ${shown}%` : ""}.</p>
              {result && (
                <Link href={after(`/learn/c/${token}`, result)} className={buttonVariants({ size: "lg" })}>
                  {result.finished && result.certificate ? "Get your certificate" : result.next ? "Next lesson" : "Back to the course"}
                </Link>
              )}
            </div>
          )}
        </div>
        {!done && (
          <Button type="submit" size="lg" loading={pending}>
            Check my answers
          </Button>
        )}
      </form>
    </section>
  );
}

export const PrintButton = () => (
  <Button size="lg" onClick={() => window.print()}>
    Print or save as PDF
  </Button>
);

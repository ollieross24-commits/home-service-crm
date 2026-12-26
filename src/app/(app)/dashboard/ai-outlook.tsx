"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { closedIn, PACES, type Pace } from "@/lib/ai-outlook";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import type { AiOutlook } from "@/server/domain/ai/outlook";
import { planChangeAction, refreshOutlookAction } from "../settings/ai/actions";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LINK = "font-medium text-primary underline-offset-4 hover:underline";

export function WhichProjection({ ai, onPick }: { ai: boolean; onPick: (ai: boolean) => void }) {
  return (
    <div className="px-4 pt-4 sm:px-6">
      <div className="inline-flex rounded-lg bg-surface-2 p-0.5" role="group" aria-label="Projection">
        {([[false, "Past months only"], [true, "With what you told the AI"]] as const).map(([v, label]) => (
          <button key={label} type="button" aria-pressed={ai === v} onClick={() => onPick(v)} className={cn("rounded-md px-3 py-1 text-small font-medium transition-colors", ai === v ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Jan to Mar, Nov": the months at one pace, runs drawn together. */
function months(paces: Pace[], p: Pace) {
  const at = paces.flatMap((x, i) => (x === p ? [i] : []));
  const runs: number[][] = [];
  for (const i of at) {
    const last = runs.at(-1);
    if (last && last.at(-1) === i - 1) last.push(i);
    else runs.push([i]);
  }
  return runs.map((r) => (r.length > 2 ? `${MONTHS[r[0]]} to ${MONTHS[r.at(-1)!]}` : r.map((i) => MONTHS[i]).join(", "))).join(", ");
}

/** What the AI took from the owner's words. The amounts under it are worked out by the forecast itself. */
export function AiReasons({ o, tz }: { o: AiOutlook; tz: string }) {
  const { pending, run } = useRun();
  const x = o.outlook;
  const refresh = (
    <Button size="sm" variant="secondary" loading={pending} onClick={() => run(refreshOutlookAction)}>
      {x ? "Work it out again" : "Work it out"}
    </Button>
  );
  if (!x)
    return (
      <div className="px-4 py-6 sm:px-6">
        <h3 className="text-title font-semibold">{o.told ? "Ready to work out your year" : "Tell it about your year first"}</h3>
        <p className="mt-1 max-w-prose text-body text-muted-foreground">
          {o.told
            ? "It reads what you said about your business: busy and slow months, hires, price changes and months you close. Then it works out the next 12 months with that in it."
            : "Answer the last two questions on the training page: what a normal month looks like, and what's changing. The projection is built on those."}
        </p>
        <div className="mt-3 flex items-center gap-4">
          {o.told ? o.canChange && refresh : (
            <Button size="sm" asChild>
              <Link href="/settings/ai">Answer the questions</Link>
            </Button>
          )}
        </div>
      </div>
    );
  const shape = [...PACES].reverse().filter((p) => p !== "normal" && x.paces.includes(p));
  const label: Record<Pace, string> = { closed: "Closed", slow: "Slow", normal: "Normal", busy: "Busy", peak: "Busiest" };
  return (
    <div className="mt-4 border-t border-border px-4 py-4 sm:px-6">
      <h3 className="text-body font-semibold">Why it looks like this</h3>
      {x.summary && <p className="mt-1 max-w-prose text-body">{x.summary}</p>}
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-small">
        {shape.map((p) => (
          <div key={p}>
            <dt className="text-muted-foreground">{label[p]}</dt>
            <dd className="font-medium">{months(x.paces, p)}</dd>
          </div>
        ))}
      </dl>
      {o.toPlan.length > 0 && (
        <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
          {o.toPlan.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5">
              <p className="min-w-0 flex-1 basis-56 text-body">
                {c.label}, {MONTHS[Number(c.month.slice(5)) - 1]} {c.month.slice(0, 4)}
                <span className="block text-small text-muted-foreground">You said: &ldquo;{c.said}&rdquo;</span>
              </p>
              {o.canChange && (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => planChangeAction(c.id))}>
                  Add to my plan
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {x.steps.length > 0 && (
        <>
          <h3 className="mt-4 text-body font-semibold">What would help</h3>
          <ul className="mt-1 max-w-prose list-disc space-y-1 pl-5 text-body">
            {x.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-muted-foreground">
        {o.canChange && refresh}
        <span>
          Read {formatInTz(x.at, tz, "MMM d")} from{" "}
          <Link href="/settings/ai" className={LINK}>
            what you told it
          </Link>
          .{x.missing.length > 0 && ` It would help to know: ${x.missing.map((m) => m.replace(/[.?]$/, "")).join("; ")}.`}
          {closedIn(x.paces).length > 0 && " Closed months bring in nothing here."}
        </span>
      </div>
    </div>
  );
}

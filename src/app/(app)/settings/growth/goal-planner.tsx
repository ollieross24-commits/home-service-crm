"use client";
import { useMemo, useState, useTransition } from "react";
import { Check, Flag, Target } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MIX_PRESETS, mixVisits, normalizeMix, planForGoal, type PlanMix } from "@/lib/goal-plan";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { saveGoalPlanAction } from "./actions";
import { BottleneckQuiz } from "./bottleneck-quiz";

export type PlannerFacts = {
  avgJobCents: number;
  winRate: number;
  workDaysPerWeek: number;
  jobsPerTechDay: number;
  planWinRate: number;
  planMonthlyCents: number;
  planArrCents: number;
  planVisitsPerYear: number;
  planCounts: { quarterly: number; triannual: number; biannual: number; other: number };
  mix: PlanMix;
  retention: number;
  monthlyCents: number;
  techs: number;
  activePlans: number;
  history: { avgJobCents: number | null; winRate: number | null; quotes: number; plansPerMonth: number; planWinRate: number | null; planPriceCents: number | null };
};
export type SavedGoal = { goalCents: number | null; kind: "revenue" | "arr"; period: "month" | "year"; answers: Record<string, string> };

const one = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-CA");
const num = (v: string) => {
  const n = Number(v.replace(/[$,%\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const pctStr = (n: number) => String(Math.round(n * 1000) / 10);

/** Pick a goal, say what your average job is and how customers split between plans and one-time jobs; see what it takes. */
export function GoalPlanner({ facts, saved, closedMonths, canEdit, currency }: { facts: PlannerFacts; saved: SavedGoal; closedMonths: number[]; canEdit: boolean; currency: string }) {
  const dollars = (c: number) => formatMoney(c, currency, { showCents: false });
  const [kind, setKind] = useState<"revenue" | "arr">(saved.kind);
  const [period, setPeriod] = useState<"month" | "year">(saved.period);
  const [goal, setGoal] = useState(saved.goalCents ? String(saved.goalCents / 100) : String(Math.max(10000, Math.ceil((facts.monthlyCents * 1.5) / 100000) * 1000)));
  const [win, setWin] = useState(String(Math.round(facts.winRate * 100)));
  const [days, setDays] = useState(String(facts.workDaysPerWeek));
  const [perTech, setPerTech] = useState(String(facts.jobsPerTechDay));
  const [avg, setAvg] = useState(String(Math.round(facts.avgJobCents / 100)));
  const [mix, setMix] = useState({ quarterly: pctStr(facts.mix.quarterly), triannual: pctStr(facts.mix.triannual), biannual: pctStr(facts.mix.biannual), oneTime: pctStr(facts.mix.oneTime) });
  const [retention, setRetention] = useState(String(Math.round(facts.retention * 100)));
  const [dirty, setDirty] = useState(!saved.goalCents);
  const [pending, start] = useTransition();
  const touch = () => setDirty(true);
  const edit = (f: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    f(e.target.value);
    touch();
  };

  const mixNow: PlanMix = { quarterly: num(mix.quarterly) / 100, triannual: num(mix.triannual) / 100, biannual: num(mix.biannual) / 100, oneTime: num(mix.oneTime) / 100 };
  const mixTotal = Math.round((mixNow.quarterly + mixNow.triannual + mixNow.biannual + mixNow.oneTime) * 100);
  const shares = mixVisits(mixNow);
  const setPreset = (m: PlanMix) => {
    setMix({ quarterly: pctStr(m.quarterly), triannual: pctStr(m.triannual), biannual: pctStr(m.biannual), oneTime: pctStr(m.oneTime) });
    touch();
  };
  // The plans running now, scaled to the share of customers who take a plan.
  const mine = useMemo<PlanMix | null>(() => {
    const c = facts.planCounts;
    const total = c.quarterly + c.triannual + c.biannual + c.other;
    if (total < 1) return null;
    const share = Math.min(0.9, Math.max(0.05, facts.history.planWinRate ?? 0.3));
    return { quarterly: (c.quarterly / total) * share, triannual: (c.triannual / total) * share, biannual: ((c.biannual + c.other) / total) * share, oneTime: 1 - share };
  }, [facts]);

  const inputs = useMemo(
    () => ({
      goalCents: num(goal) * 100,
      kind,
      period,
      avgJobCents: Math.max(1, num(avg)) * 100,
      workDaysPerWeek: Math.min(7, Math.max(1, num(days) || 5)),
      winRate: Math.min(100, Math.max(1, num(win) || 30)) / 100,
      jobsPerTechDay: Math.max(0.5, num(perTech) || 3),
      closedMonths,
      mix: mixNow,
      retention: Math.min(100, Math.max(0, num(retention))) / 100,
      planArrCents: facts.planArrCents,
      planVisitsPerYear: facts.planVisitsPerYear,
      currentMonthlyCents: facts.monthlyCents,
      techs: facts.techs,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goal, kind, period, avg, days, win, perTech, mix, retention, closedMonths, facts],
  );
  const p = useMemo(() => planForGoal(inputs), [inputs]);

  const save = () =>
    start(async () => {
      const m = normalizeMix(mixNow);
      const r = await saveGoalPlanAction({
        goalCents: Math.round(num(goal) * 100),
        kind,
        period,
        winRate: Math.min(100, Math.max(1, num(win))) / 100,
        workDaysPerWeek: num(days),
        jobsPerTechDay: num(perTech),
        avgJobCents: Math.round(num(avg) * 100),
        mix: m,
        retention: Math.min(100, Math.max(0, num(retention))) / 100,
      });
      if (r.ok) {
        toast.success("Goal saved. Your dashboard tracks it.");
        setDirty(false);
      } else toast.error(r.message ?? "Couldn't save");
    });

  const h = facts.history;
  const dayCount = Math.min(7, Math.max(1, num(days) || 5));
  return (
    <Card>
      <CardHeader title="Your goal" description="Say what you want to reach and what an average job brings in. Squall works out how many customers, quotes, houses a day and people it takes, and what's likely to hold you back." />
      <CardBody className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label="What the goal measures">
            {(
              [
                ["revenue", "Revenue"],
                ["arr", "ARR (plans)"],
              ] as const
            ).map(([x, label]) => (
              <button
                key={x}
                type="button"
                role="radio"
                aria-checked={kind === x}
                disabled={!canEdit}
                onClick={() => {
                  setKind(x);
                  touch();
                }}
                className={cn("h-9 rounded-md px-3.5 text-[13.5px] font-medium transition-colors", kind === x ? "bg-foreground text-background" : "text-muted-foreground hover:bg-surface-2")}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="text-[12.5px] text-muted-foreground">
            Goal
            <span className="relative mt-1 block">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-muted-foreground">$</span>
              <Input value={goal} onChange={edit(setGoal)} inputMode="decimal" disabled={!canEdit} className="h-11 w-40 pl-6 text-[18px] font-semibold tabular" aria-label="Goal in dollars" />
            </span>
          </label>
          {kind === "revenue" ? (
            <div className="flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label="Goal period">
              {(["month", "year"] as const).map((x) => (
                <button
                  key={x}
                  type="button"
                  role="radio"
                  aria-checked={period === x}
                  disabled={!canEdit}
                  onClick={() => {
                    setPeriod(x);
                    touch();
                  }}
                  className={cn("h-9 rounded-md px-3.5 text-[13.5px] font-medium transition-colors", period === x ? "bg-foreground text-background" : "text-muted-foreground hover:bg-surface-2")}
                >
                  a {x}
                </button>
              ))}
            </div>
          ) : (
            <p className="pb-2 text-[13px] text-muted-foreground">a year, from service plans running at the end of it</p>
          )}
        </div>
        {kind === "arr" && <p className="-mt-2 text-[12.5px] text-muted-foreground">ARR is what your service plans bring in over a year. It's the part of your income that comes back without a new sale.</p>}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,260px)_1fr]">
          <div className="space-y-3">
            <label className="block text-[12.5px] text-muted-foreground">
              Average job price
              <span className="relative mt-1 block">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-muted-foreground">$</span>
                <Input value={avg} onChange={edit(setAvg)} inputMode="decimal" disabled={!canEdit} className="h-11 pl-6 text-[18px] font-semibold tabular" aria-label="Average job price in dollars" />
              </span>
              <span className="mt-1 block text-[12px]">{h.avgJobCents ? `Your last year: ${dollars(h.avgJobCents)}. Plan visits count at this price too.` : "What one visit usually brings in. Plan visits count at this price too."}</span>
            </label>
          </div>
          <div className="rounded-xl border border-border p-3.5">
            <p className="text-[13.5px] font-medium">What new customers choose</p>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Out of every 100 new customers, how many take each. Start from a mix and change it.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {MIX_PRESETS.map((x) => (
                <button key={x.key} type="button" disabled={!canEdit} title={x.note} onClick={() => setPreset(x.mix)} className="rounded-full border border-border px-3 py-1 text-[12.5px] font-medium text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-60">
                  {x.label}
                </button>
              ))}
              {mine && (
                <button type="button" disabled={!canEdit} title="From the plans you're running now" onClick={() => setPreset(mine)} className="rounded-full border border-border px-3 py-1 text-[12.5px] font-medium text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-60">
                  My plans
                </button>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(
                [
                  ["quarterly", "Quarterly", "4 visits a year"],
                  ["triannual", "3 a year", "3 visits a year"],
                  ["biannual", "Twice a year", "2 visits a year"],
                  ["oneTime", "One-time", "1 visit, no plan"],
                ] as const
              ).map(([k, label, sub]) => (
                <label key={k} className="text-[12.5px] text-muted-foreground">
                  {label}
                  <span className="relative mt-1 block">
                    <Input value={mix[k]} onChange={edit((v) => setMix((s) => ({ ...s, [k]: v })))} inputMode="decimal" disabled={!canEdit} className="pr-6 tabular" aria-label={`${label} share of new customers, percent`} />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                  </span>
                  <span className="mt-0.5 block text-[11.5px]">{sub}</span>
                </label>
              ))}
            </div>
            <p className={cn("mt-2 text-[12.5px]", mixTotal === 100 ? "text-muted-foreground" : "text-warning")}>
              {mixTotal === 100 ? `${Math.round(shares.planShare * 100)}% of new customers take a plan.` : `Adds up to ${mixTotal}%. Squall scales it to 100%, so ${Math.round(shares.planShare * 100)}% take a plan.`}
              {" "}These are starting guesses, not measured numbers. Use yours as you learn them.
            </p>
          </div>
        </div>

        {facts.monthlyCents > 0 && (
          <p className="text-[13px] text-muted-foreground">
            You&apos;re at about {dollars(facts.monthlyCents)} a month now{p.gap >= 2 ? `, so this is about ${one(p.gap + 1)}× that` : p.gap > 0.01 ? `, so this is ${Math.round(p.gap * 100)}% more` : p.gap < -0.01 ? ", already past this" : ""}.
            {facts.planArrCents > 0 ? ` Your plans bring in ${dollars(facts.planArrCents)} a year (ARR).` : ""}
          </p>
        )}

        {/* The answer first. */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat big label="new customers a month" value={p.reachable ? String(Math.ceil(p.customersPerMonth)) : "—"} sub={p.reachable ? `${Math.ceil(p.customersPerYear)} this year` : "add plans to the mix"} />
          <Stat label="quotes a week" value={String(Math.ceil(p.quotesPerWeek))} sub={`${Math.round(inputs.winRate * 100)}% become customers`} />
          <Stat label={`houses a day, ${dayCount} days a week`} value={one(p.jobsPerDay)} sub={`${Math.ceil(p.visitsPerYear)} visits this year`} />
          <Stat label="new plans a month" value={one(p.newPlansPerMonth)} sub={`${Math.round(p.oneTimePerYear / p.openMonths)} one-time a month`} />
          <Stat label={p.techsNeeded === 1 ? "tech or crew" : "techs or crews"} value={String(p.techsNeeded)} sub={p.techsNeeded > facts.techs ? `${p.techsNeeded - facts.techs} more than now` : "you have enough"} />
        </div>
        <p className="text-[13px] text-muted-foreground">
          This lands at {dollars(p.yearlyCents)} of revenue ({dollars(p.monthlyCents)} a month over {p.openMonths} open months) and {dollars(p.arrCents)} of ARR at the end of the year.
          {p.fromPlansCents > 0 && ` Plans make ${dollars(p.fromPlansCents)} of that revenue and one-time jobs ${dollars(p.fromJobsCents)}.`}
        </p>

        <details className="rounded-xl border border-border p-3.5">
          <summary className="cursor-pointer text-[13.5px] font-medium">Show the math</summary>
          <dl className="mt-3 divide-y divide-border text-[13px]">
            {p.math.map((m) => (
              <div key={m.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
                <dt className="text-muted-foreground">{m.label}</dt>
                <dd className="text-right tabular">
                  <span className="font-medium">{m.value}</span>
                  {m.note && <span className="block text-[12px] text-muted-foreground">{m.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </details>

        <div>
          <h3 className="flex items-center gap-1.5 text-[14px] font-semibold">
            <Target className="size-4 text-primary" aria-hidden /> The plan
          </h3>
          <ol className="mt-2 space-y-1.5 text-[13.5px]">
            {p.steps.map((s, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary-soft text-[11.5px] font-semibold text-primary-soft-foreground">{i + 1}</span>
                <span>{s}</span>
              </li>
            ))}
          </ol>
        </div>

        <details className="rounded-xl border border-border p-3.5" open={!saved.goalCents}>
          <summary className="cursor-pointer text-[13.5px] font-medium">Your other numbers</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Quote close rate (%)" value={win} onChange={edit(setWin)} disabled={!canEdit} hint={h.winRate !== null ? `Your last ${h.quotes} quotes: ${Math.round(h.winRate * 100)}%` : "Of the quotes you give, how many become jobs. Starts at 30%."} />
            <Field label="Plans that renew each year (%)" value={retention} onChange={edit(setRetention)} disabled={!canEdit} hint="Of your plan customers, how many stay another year. Starts at 85%." />
            <Field label="Days worked a week" value={days} onChange={edit(setDays)} disabled={!canEdit} />
            <Field label="Houses one tech does a day" value={perTech} onChange={edit(setPerTech)} disabled={!canEdit} />
          </div>
        </details>

        <BottleneckQuiz
          canEdit={canEdit}
          saved={saved.answers}
          facts={{ quotesPerWeekNeeded: p.quotesPerWeek, historyWinRate: h.winRate, historyQuotes: h.quotes, planShare: shares.planShare }}
        />

        {p.walls.length > 0 && (
          <div>
            <h3 className="text-[14px] font-semibold">Walls on the way</h3>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Monthly revenue levels where businesses like yours tend to stall. If you've already got what's listed, use the questions above to find what's really in the way.</p>
            <ol className="mt-3 grid gap-2 lg:grid-cols-2">
              {p.walls.map((w) => (
                <li key={w.cents} className={cn("flex gap-3 rounded-xl border p-3", w.status === "now" ? "border-warning/50 bg-warning-soft/40" : "border-border")}>
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", w.status === "behind" ? "bg-success-soft text-success" : w.status === "now" ? "bg-warning-soft text-warning" : "bg-surface-2 text-subtle-foreground")}>
                    {w.status === "behind" ? <Check className="size-4" aria-hidden /> : <Flag className="size-4" aria-hidden />}
                  </span>
                  <span className="min-w-0 text-[13px]">
                    <span className="block font-semibold tabular">
                      {dollars(w.cents)} a month{w.status === "behind" ? " · past it" : w.status === "now" ? " · your next wall" : ""}
                    </span>
                    <span className="block text-muted-foreground">{w.label}</span>
                    {w.status !== "behind" && (
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                        {w.how.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            {dirty && <span className="text-[12.5px] text-muted-foreground">Not saved yet</span>}
            <Button onClick={save} loading={pending} disabled={!dirty || num(goal) <= 0}>
              Save goal
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function Stat({ label, value, sub, big }: { label: string; value: string; sub?: string; big?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-3.5", big ? "col-span-2 border-primary/40 bg-primary-soft/40 lg:col-span-1" : "border-border")}>
      <p className={cn("font-semibold tabular tracking-tight", big ? "text-[34px] leading-none text-primary" : "text-[24px] leading-none")}>{value}</p>
      <p className="mt-1.5 text-[13px] font-medium">{label}</p>
      {sub && <p className="text-[12.5px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Field({ label, hint, ...props }: { label: string; hint?: string } & React.ComponentProps<typeof Input>) {
  return (
    <label className="text-[12.5px] text-muted-foreground">
      {label}
      <Input inputMode="decimal" className="mt-1 tabular" {...props} />
      {hint && <span className="mt-1 block text-[12px]">{hint}</span>}
    </label>
  );
}

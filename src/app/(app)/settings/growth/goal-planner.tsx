"use client";
import { useMemo, useState, useTransition } from "react";
import { Check, Flag, Target } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { planForGoal } from "@/lib/goal-plan";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { saveGoalPlanAction } from "./actions";

export type PlannerFacts = {
  avgJobCents: number;
  winRate: number;
  workDaysPerWeek: number;
  jobsPerTechDay: number;
  planWinRate: number;
  planMonthlyCents: number;
  avgPlanMonthlyCents: number;
  monthlyCents: number;
  techs: number;
  activePlans: number;
  history: { avgJobCents: number | null; winRate: number | null; quotes: number; plansPerMonth: number; planWinRate: number | null; planPriceCents: number | null };
};
export type SavedGoal = { goalCents: number | null; period: "month" | "year" };

const dollars = (c: number) => formatMoney(c, "CAD", { showCents: false });
const one = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-CA");
const num = (v: string) => {
  const n = Number(v.replace(/[$,%\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Pick a revenue goal; see the houses, quotes, people and service plans it takes, and the walls on the way. */
export function GoalPlanner({ facts, saved, closedMonths, canEdit }: { facts: PlannerFacts; saved: SavedGoal; closedMonths: number[]; canEdit: boolean }) {
  const [period, setPeriod] = useState<"month" | "year">(saved.period);
  const [goal, setGoal] = useState(saved.goalCents ? String(saved.goalCents / 100) : String(Math.max(10000, Math.ceil((facts.monthlyCents * 1.5) / 100000) * 1000)));
  const [win, setWin] = useState(String(Math.round(facts.winRate * 100)));
  const [days, setDays] = useState(String(facts.workDaysPerWeek));
  const [perTech, setPerTech] = useState(String(facts.jobsPerTechDay));
  const [avg, setAvg] = useState(String(Math.round(facts.avgJobCents / 100)));
  const [planWin, setPlanWin] = useState(String(Math.round(facts.planWinRate * 100)));
  const [planPrice, setPlanPrice] = useState(String(Math.round(facts.avgPlanMonthlyCents / 100)));
  const [dirty, setDirty] = useState(!saved.goalCents);
  const [pending, start] = useTransition();
  const edit = (f: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    f(e.target.value);
    setDirty(true);
  };

  const p = useMemo(
    () =>
      planForGoal({
        goalCents: num(goal) * 100,
        period,
        avgJobCents: Math.max(1, num(avg)) * 100,
        workDaysPerWeek: Math.min(7, Math.max(1, num(days) || 5)),
        winRate: Math.min(100, Math.max(1, num(win) || 30)) / 100,
        jobsPerTechDay: Math.max(0.5, num(perTech) || 3),
        closedMonths,
        planMonthlyCents: facts.planMonthlyCents,
        avgPlanMonthlyCents: Math.max(0, num(planPrice)) * 100,
        planWinRate: Math.min(100, Math.max(0, num(planWin))) / 100,
        currentMonthlyCents: facts.monthlyCents,
        techs: facts.techs,
      }),
    [goal, period, avg, days, win, perTech, planWin, planPrice, closedMonths, facts],
  );

  const save = () =>
    start(async () => {
      const r = await saveGoalPlanAction({
        goalCents: Math.round(num(goal) * 100),
        period,
        winRate: Math.min(100, Math.max(1, num(win))) / 100,
        workDaysPerWeek: num(days),
        jobsPerTechDay: num(perTech),
        avgJobCents: Math.round(num(avg) * 100),
        planWinRate: Math.min(100, Math.max(0, num(planWin))) / 100,
        planPriceCents: Math.round(num(planPrice) * 100),
      });
      if (r.ok) {
        toast.success("Goal saved. Your dashboard tracks it.");
        setDirty(false);
      } else toast.error(r.message ?? "Couldn't save");
    });

  const h = facts.history;
  const planShare = p.monthlyCents > 0 ? Math.round((p.fromPlansCents / p.monthlyCents) * 100) : 0;
  return (
    <Card>
      <CardHeader title="Your goal" description="Set what you want to bring in. Squall works out how many houses that takes, how many quotes, how many people, and the walls in the way." />
      <CardBody className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[12.5px] text-muted-foreground">
            Goal
            <span className="relative mt-1 block">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-muted-foreground">$</span>
              <Input value={goal} onChange={edit(setGoal)} inputMode="decimal" disabled={!canEdit} className="h-11 w-40 pl-6 text-[18px] font-semibold tabular" aria-label="Revenue goal in dollars" />
            </span>
          </label>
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
                  setDirty(true);
                }}
                className={cn("h-9 rounded-md px-3.5 text-[13.5px] font-medium transition-colors", period === x ? "bg-foreground text-background" : "text-muted-foreground hover:bg-surface-2")}
              >
                a {x}
              </button>
            ))}
          </div>
          {facts.monthlyCents > 0 && (
            <p className="pb-2 text-[13px] text-muted-foreground">
              You&apos;re at about {dollars(facts.monthlyCents)} a month now{p.gap >= 2 ? `, so this is about ${one(p.gap + 1)}× that` : p.gap > 0.01 ? `, so this is ${Math.round(p.gap * 100)}% more` : p.gap < -0.01 ? ", already past this" : ""}.
            </p>
          )}
        </div>

        {/* The answer first: houses a day. */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat big label={`houses a day, ${Math.min(7, Math.max(1, num(days) || 5))} days a week`} value={one(p.jobsPerDay)} />
          <Stat label="houses a week" value={String(Math.ceil(p.jobsPerWeek))} sub={`${Math.ceil(p.jobsPerMonth)} a month at ${dollars(Math.max(1, num(avg)) * 100)} each`} />
          <Stat label="quotes a week" value={String(Math.ceil(p.quotesPerWeek))} sub={`${one(p.quotesPerDay)} a day at a ${Math.round(Math.min(100, Math.max(1, num(win) || 30)))}% close rate`} />
          <Stat label="new service plans a month" value={one(p.newPlansPerMonth)} sub={`${Math.round(Math.min(100, Math.max(0, num(planWin))))}% of houses sign up`} />
          <Stat label={p.techsNeeded === 1 ? "tech or crew" : "techs or crews"} value={String(p.techsNeeded)} sub={p.techsNeeded > facts.techs ? `${p.techsNeeded - facts.techs} more than now` : "you have enough"} />
        </div>
        <p className="text-[13px] text-muted-foreground">
          {dollars(p.monthlyCents)} a month over {p.openMonths} open months is {dollars(p.yearlyCents)} a year.
          {p.fromPlansCents > 0 && ` Service plans cover ${dollars(p.fromPlansCents)} of each month (${planShare}%), so one-off jobs make up ${dollars(p.fromJobsCents)}.`}
        </p>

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
          <summary className="cursor-pointer text-[13.5px] font-medium">Your numbers</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              label="Service plan win rate (%)"
              value={planWin}
              onChange={edit(setPlanWin)}
              disabled={!canEdit}
              hint={`Of the houses you do, how many sign up for a plan. ${h.planWinRate !== null ? `Your last 6 months: ${Math.round(h.planWinRate * 100)}%.` : "Starts at 30%. Change it once you know yours."}`}
            />
            <Field
              label="Service plan price a month ($)"
              value={planPrice}
              onChange={edit(setPlanPrice)}
              disabled={!canEdit}
              hint={h.planPriceCents ? `Your ${facts.activePlans} running plans average ${dollars(h.planPriceCents)}.` : "A guess: two visits a year at your average job. Change it to your plan's price."}
            />
            <Field label="Quote close rate (%)" value={win} onChange={edit(setWin)} disabled={!canEdit} hint={h.winRate !== null ? `Your last ${h.quotes} quotes: ${Math.round(h.winRate * 100)}%` : "Of the quotes you give, how many become jobs. Starts at 30%."} />
            <Field label="Average job ($)" value={avg} onChange={edit(setAvg)} disabled={!canEdit} hint={h.avgJobCents ? `Your last year: ${dollars(h.avgJobCents)}` : "Your usual price for one house"} />
            <Field label="Days worked a week" value={days} onChange={edit(setDays)} disabled={!canEdit} />
            <Field label="Houses one tech does a day" value={perTech} onChange={edit(setPerTech)} disabled={!canEdit} />
          </div>
        </details>

        {p.walls.length > 0 && (
          <div>
            <h3 className="text-[14px] font-semibold">Walls on the way</h3>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Monthly revenue levels where businesses like yours tend to stall, and what gets them past.</p>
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

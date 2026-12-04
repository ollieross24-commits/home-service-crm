import { BARRIERS, WEEKS_PER_MONTH, type Barrier } from "./forecast";

/**
 * Turns a revenue goal into the work it takes: houses a day, quotes a week, crews and service plans.
 * Plain arithmetic on the business's own numbers; every input can be changed by the owner.
 */

export type GoalInputs = {
  /** The goal, in cents, for the period below. */
  goalCents: number;
  period: "month" | "year";
  /** Average pre-tax price of a finished job. */
  avgJobCents: number;
  workDaysPerWeek: number;
  /** Share of quotes that turn into jobs (0.3 = 30%). */
  winRate: number;
  /** Share of one-off customers who sign up for a service plan (0.3 = 30%). */
  planWinRate: number;
  /** Houses one tech or crew can finish in a day. */
  jobsPerTechDay: number;
  /** Months closed for the season (1–12). */
  closedMonths: number[];
  /** What service plans already bring in each month. */
  planMonthlyCents: number;
  /** What one service plan brings in each month, on average. */
  avgPlanMonthlyCents: number;
  /** Revenue now, per month (last three months' average). */
  currentMonthlyCents: number;
  /** Techs working now. */
  techs: number;
};

export type GoalWall = Barrier & { status: "behind" | "now" | "ahead" };

export type GoalPlan = {
  /** Revenue needed in each open month. */
  monthlyCents: number;
  yearlyCents: number;
  openMonths: number;
  /** Of the monthly goal: from service plans (running now plus the year's new signings, averaged) and from one-off jobs. */
  fromPlansCents: number;
  fromJobsCents: number;
  jobsPerMonth: number;
  /** New service plans signed each month from those one-off jobs. */
  newPlansPerMonth: number;
  jobsPerWeek: number;
  jobsPerDay: number;
  quotesPerWeek: number;
  quotesPerDay: number;
  techsNeeded: number;
  /** How far the goal is from now, as a fraction (0.5 = 50% more than now). */
  gap: number;
  /** Walls up to the goal: ones already behind the business, the next one, and the rest before the goal. */
  walls: GoalWall[];
  steps: string[];
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const money = (c: number) => "$" + Math.round(c / 100).toLocaleString("en-CA");

export function planForGoal(i: GoalInputs): GoalPlan {
  const openMonths = Math.max(1, 12 - new Set(i.closedMonths.filter((m) => m >= 1 && m <= 12)).size);
  const monthlyCents = i.period === "year" ? i.goalCents / openMonths : i.goalCents;
  const yearlyCents = monthlyCents * openMonths;
  const avg = Math.max(100, i.avgJobCents);
  const planWin = Math.max(0, Math.min(1, i.planWinRate));
  // Each one-off job signs a plan planWin of the time. Plans signed through the year average out to
  // (open months + 1) / 2 months of billing in a typical month, so every job is worth its price plus that.
  const planValuePerJob = planWin * Math.max(0, i.avgPlanMonthlyCents) * ((openMonths + 1) / 2);
  const needed = Math.max(0, monthlyCents - i.planMonthlyCents);
  const jobsPerMonth = needed / (avg + planValuePerJob);
  const newPlansPerMonth = jobsPerMonth * planWin;
  const fromPlansCents = Math.min(monthlyCents, i.planMonthlyCents + jobsPerMonth * planValuePerJob);
  const fromJobsCents = Math.max(0, monthlyCents - fromPlansCents);
  const days = Math.max(1, Math.min(7, i.workDaysPerWeek));
  const jobsPerWeek = jobsPerMonth / WEEKS_PER_MONTH;
  const jobsPerDay = jobsPerWeek / days;
  const win = Math.max(0.01, Math.min(1, i.winRate));
  const quotesPerWeek = jobsPerWeek / win;
  const techsNeeded = Math.max(1, Math.ceil(jobsPerDay / Math.max(0.5, i.jobsPerTechDay) - 1e-9));
  const gap = i.currentMonthlyCents > 0 ? monthlyCents / i.currentMonthlyCents - 1 : 1;

  const walls: GoalWall[] = BARRIERS.filter((b) => b.cents <= monthlyCents * 1.0001 || b.cents <= i.currentMonthlyCents).map((b) => ({
    ...b,
    status: (b.cents <= i.currentMonthlyCents ? "behind" : "ahead") as GoalWall["status"],
  }));
  const firstAhead = walls.findIndex((w) => w.status === "ahead");
  if (firstAhead >= 0) walls[firstAhead].status = "now";

  const steps: string[] = [];
  steps.push(`Finish ${r1(jobsPerDay)} houses a day, ${days} days a week (${Math.ceil(jobsPerWeek)} a week at about ${money(avg)} each).`);
  steps.push(`Give ${Math.ceil(quotesPerWeek)} quotes a week. At a ${Math.round(win * 100)}% close rate that's ${Math.ceil(jobsPerWeek)} jobs.`);
  if (techsNeeded > i.techs) steps.push(`Have ${techsNeeded} techs or crews working (${techsNeeded - i.techs} more than now), each doing about ${r1(i.jobsPerTechDay)} houses a day.`);
  else steps.push(`Your ${i.techs} ${i.techs === 1 ? "tech" : "techs"} can cover it at about ${r1(jobsPerDay / Math.max(1, i.techs))} houses a day each.`);
  if (i.avgPlanMonthlyCents > 0 && planWin > 0) {
    steps.push(
      `Offer a service plan at every house. At a ${Math.round(planWin * 100)}% win rate that's about ${r1(newPlansPerMonth)} new plans a month at ${money(i.avgPlanMonthlyCents)} a month each. With the plans running now they cover ${money(fromPlansCents)} of a typical month.`,
    );
  } else if (i.avgPlanMonthlyCents > 0) {
    steps.push(`Offer a service plan at every house. ${Math.ceil((monthlyCents * 0.1) / i.avgPlanMonthlyCents)} plans cover 10% of the goal before you book a single one-off job.`);
  }
  const next = walls.find((w) => w.status === "now");
  if (next) steps.push(`Get past the ${money(next.cents)} a month wall: ${next.how[0].charAt(0).toLowerCase()}${next.how[0].slice(1)}.`);

  return { monthlyCents, yearlyCents, openMonths, fromPlansCents, fromJobsCents, jobsPerMonth, newPlansPerMonth, jobsPerWeek, jobsPerDay, quotesPerWeek, quotesPerDay: quotesPerWeek / days, techsNeeded, gap, walls, steps };
}

import { BARRIERS, WEEKS_PER_MONTH, type Barrier } from "./forecast";

/**
 * Turns a goal into the work it takes. The goal is either the year's revenue or ARR (the yearly value of the service
 * plans you're running at the end of the year). Every customer you win takes a plan or a one-time job, and the mix
 * decides what they're worth. All of it is plain arithmetic on numbers the owner can see and change, and `math` lists
 * every line so it can be checked by hand.
 */

export type PlanMix = { quarterly: number; triannual: number; biannual: number; oneTime: number };
export const CADENCES = [
  { key: "quarterly", label: "Quarterly", visits: 4 },
  { key: "triannual", label: "3 a year", visits: 3 },
  { key: "biannual", label: "Twice a year", visits: 2 },
] as const;
export const VISITS: Record<"quarterly" | "triannual" | "biannual", number> = { quarterly: 4, triannual: 3, biannual: 2 };

/**
 * Starting points for the mix of what new customers choose. These are guesses to begin from, not measured numbers:
 * replace them with your own once you've signed a few plans.
 */
export const MIX_PRESETS: { key: string; label: string; note: string; mix: PlanMix }[] = [
  { key: "typical", label: "Typical start", note: "Most houses stay one-time, about 3 in 10 take a plan", mix: { quarterly: 0.08, triannual: 0.07, biannual: 0.15, oneTime: 0.7 } },
  { key: "plans", label: "Plan-focused", note: "You offer a plan at every house and most say yes", mix: { quarterly: 0.2, triannual: 0.15, biannual: 0.25, oneTime: 0.4 } },
  { key: "oneoff", label: "Mostly one-time", note: "Plans are an extra, not the pitch", mix: { quarterly: 0.03, triannual: 0.02, biannual: 0.05, oneTime: 0.9 } },
];

export function normalizeMix(m: PlanMix): PlanMix {
  const c = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  const t = c(m.quarterly) + c(m.triannual) + c(m.biannual) + c(m.oneTime);
  if (t <= 0) return { quarterly: 0, triannual: 0, biannual: 0, oneTime: 1 };
  return { quarterly: c(m.quarterly) / t, triannual: c(m.triannual) / t, biannual: c(m.biannual) / t, oneTime: c(m.oneTime) / t };
}

/** Visits a year one new customer is worth once their plan is running, and visits in the year they sign. */
export function mixVisits(m: PlanMix) {
  const x = normalizeMix(m);
  const planShare = x.quarterly + x.triannual + x.biannual;
  // Plans are signed evenly through the year with the first visit at signing, so a plan of v visits a year
  // gets (v + 1) / 2 of them in its first year: 2.5 for quarterly, 2 for three a year, 1.5 for twice a year.
  const yearly = x.quarterly * VISITS.quarterly + x.triannual * VISITS.triannual + x.biannual * VISITS.biannual;
  const firstYear = x.quarterly * ((VISITS.quarterly + 1) / 2) + x.triannual * ((VISITS.triannual + 1) / 2) + x.biannual * ((VISITS.biannual + 1) / 2) + x.oneTime;
  return { mix: x, planShare, planVisitsPerYear: yearly, firstYearVisits: firstYear };
}

export type GoalInputs = {
  /** The goal, in cents. */
  goalCents: number;
  /** What the goal measures: the year's revenue, or ARR (yearly value of running service plans). */
  kind: "revenue" | "arr";
  /** For a revenue goal: whether the amount is a month's or a year's. */
  period: "month" | "year";
  /** Average pre-tax price of one visit or job. */
  avgJobCents: number;
  workDaysPerWeek: number;
  /** Share of quotes that turn into jobs (0.3 = 30%). */
  winRate: number;
  /** Houses one tech or crew can finish in a day. */
  jobsPerTechDay: number;
  /** Months closed for the season (1-12). */
  closedMonths: number[];
  /** What new customers choose. */
  mix: PlanMix;
  /** Share of plan customers who renew each year (0.85 = 85%). */
  retention: number;
  /** ARR of the plans running now, and the visits a year they bring. */
  planArrCents: number;
  planVisitsPerYear: number;
  /** Revenue now, per month (last three months' average). */
  currentMonthlyCents: number;
  /** Techs working now. */
  techs: number;
};

export type GoalWall = Barrier & { status: "behind" | "now" | "ahead" };
export type MathLine = { label: string; value: string; note?: string };

export type GoalPlan = {
  openMonths: number;
  /** What the plan lands on for the year, and what that is per open month. */
  yearlyCents: number;
  monthlyCents: number;
  /** ARR at the end of the year. */
  arrCents: number;
  /** ARR you keep from the plans running now, and ARR added by the new ones. */
  retainedArrCents: number;
  newArrCents: number;
  /** Year's revenue from plans (kept plus new ones' first year) and from one-time jobs. */
  fromPlansCents: number;
  fromJobsCents: number;
  /** False when the goal is ARR and the mix has no plans in it, so no amount of customers reaches it. */
  reachable: boolean;
  customersPerYear: number;
  customersPerMonth: number;
  newPlansPerYear: number;
  newPlansPerMonth: number;
  oneTimePerYear: number;
  quotesPerWeek: number;
  quotesPerDay: number;
  /** Every visit of the year: the plans you keep plus new customers. */
  visitsPerYear: number;
  jobsPerWeek: number;
  jobsPerDay: number;
  techsNeeded: number;
  /** How far the year's revenue is from now, as a fraction (0.5 = 50% more than now). */
  gap: number;
  /** Walls up to the goal: ones already behind the business, the next one, and the rest before the goal. */
  walls: GoalWall[];
  steps: string[];
  math: MathLine[];
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const money = (c: number) => "$" + Math.round(c / 100).toLocaleString("en-CA");

export function planForGoal(i: GoalInputs): GoalPlan {
  const openMonths = Math.max(1, 12 - new Set(i.closedMonths.filter((m) => m >= 1 && m <= 12)).size);
  const avg = Math.max(100, i.avgJobCents);
  const retention = Math.max(0, Math.min(1, i.retention));
  const { mix, planShare, planVisitsPerYear: newVisitsPerPlanYear, firstYearVisits } = mixVisits(i.mix);
  const days = Math.max(1, Math.min(7, i.workDaysPerWeek));
  const win = Math.max(0.01, Math.min(1, i.winRate));

  // What you keep from the plans running now, if the owner's renewal rate holds.
  const retainedArr = Math.max(0, i.planArrCents) * retention;
  const retainedVisits = Math.max(0, i.planVisitsPerYear) * retention;

  // Value of one new customer, from the mix: revenue in the year they sign, and ARR they leave running at the end.
  const revenuePerCustomer = avg * firstYearVisits;
  const arrPerCustomer = avg * newVisitsPerPlanYear;

  const goalYear = i.kind === "arr" ? i.goalCents : i.period === "year" ? i.goalCents : i.goalCents * openMonths;
  const perCustomer = i.kind === "arr" ? arrPerCustomer : revenuePerCustomer;
  // The plans you keep bring the same amount as ARR and as the year's revenue.
  const base = retainedArr;
  const reachable = perCustomer > 0;
  const customers = reachable ? Math.max(0, (goalYear - base) / perCustomer) : 0;

  const newPlans = customers * planShare;
  const oneTime = customers * mix.oneTime;
  const revenue = base + customers * revenuePerCustomer;
  const arr = retainedArr + customers * arrPerCustomer;
  const fromPlans = Math.min(revenue, retainedArr + customers * avg * (firstYearVisits - mix.oneTime));
  const fromJobs = Math.max(0, revenue - fromPlans);
  const visits = retainedVisits + customers * firstYearVisits;
  const weeks = openMonths * WEEKS_PER_MONTH;
  const jobsPerWeek = visits / weeks;
  const jobsPerDay = jobsPerWeek / days;
  const quotesPerWeek = customers / win / weeks;
  const techsNeeded = Math.max(1, Math.ceil(jobsPerDay / Math.max(0.5, i.jobsPerTechDay) - 1e-9));
  const monthly = revenue / openMonths;
  const gap = i.currentMonthlyCents > 0 ? monthly / i.currentMonthlyCents - 1 : 1;

  const level = Math.max(monthly, i.goalCents && i.kind === "revenue" && i.period === "month" ? i.goalCents : 0);
  const walls: GoalWall[] = BARRIERS.filter((b) => b.cents <= level * 1.0001 || b.cents <= i.currentMonthlyCents).map((b) => ({
    ...b,
    status: (b.cents <= i.currentMonthlyCents ? "behind" : "ahead") as GoalWall["status"],
  }));
  const firstAhead = walls.findIndex((w) => w.status === "ahead");
  if (firstAhead >= 0) walls[firstAhead].status = "now";

  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const math: MathLine[] = [
    { label: i.kind === "arr" ? "ARR goal" : i.period === "year" ? "Revenue goal for the year" : "Monthly revenue goal", value: money(i.goalCents), note: i.kind === "revenue" && i.period === "month" ? `${openMonths} open months, so ${money(goalYear)} for the year` : undefined },
    { label: "Plans you have now", value: money(i.planArrCents) + " a year", note: `${Math.round(i.planVisitsPerYear)} visits a year` },
    { label: `Kept after renewals (${pct(retention)})`, value: money(retainedArr), note: "Plans that don't renew drop out" },
    { label: "Still to find", value: money(Math.max(0, goalYear - base)), note: i.kind === "arr" ? "ARR from new plans" : "Revenue from new customers. One-time jobs are won fresh each year, so only plans you keep count as already earned" },
    { label: "One new customer is worth", value: money(perCustomer), note: i.kind === "arr" ? `ARR: the mix averages ${r1(newVisitsPerPlanYear)} plan visits a year at ${money(avg)}` : `In the year they sign: the mix averages ${r1(firstYearVisits)} visits at ${money(avg)}` },
    { label: "New customers needed", value: reachable ? String(Math.ceil(customers)) : "none can reach it", note: reachable ? `${Math.ceil(customers / openMonths)} a month over ${openMonths} open months` : "Add plans to the mix: one-time jobs don't count toward ARR" },
    { label: `Quotes at a ${pct(win)} close rate`, value: reachable ? String(Math.ceil(customers / win)) : "0", note: `${Math.ceil(quotesPerWeek)} a week` },
    { label: "Visits in the year", value: String(Math.ceil(visits)), note: `${Math.round(retainedVisits)} from plans you keep plus ${Math.round(customers * firstYearVisits)} from new customers` },
  ];

  const steps: string[] = [];
  if (!reachable) {
    steps.push("ARR is the yearly value of service plans, and your mix has no plans in it. Give some of your customers a plan to see what it takes.");
  } else if (customers <= 0.5) {
    steps.push(`The plans you have now already cover this goal (${money(retainedArr)} after renewals). Keep them renewing.`);
  } else {
    steps.push(`Win ${Math.ceil(customers)} new customers this year, about ${Math.ceil(customers / openMonths)} a month. ${Math.round(newPlans)} of them on a plan and ${Math.round(oneTime)} one-time.`);
    steps.push(`Give ${Math.ceil(quotesPerWeek)} quotes a week. At a ${pct(win)} close rate that's ${r1(customers / weeks)} new customers a week.`);
  }
  steps.push(`That puts ${Math.ceil(visits)} visits in the year: ${r1(jobsPerDay)} houses a day, ${days} days a week, at about ${money(avg)} each.`);
  if (techsNeeded > i.techs) steps.push(`Have ${techsNeeded} techs or crews working (${techsNeeded - i.techs} more than now), each doing about ${r1(i.jobsPerTechDay)} houses a day.`);
  else steps.push(`Your ${i.techs} ${i.techs === 1 ? "tech" : "techs"} can cover it at about ${r1(jobsPerDay / Math.max(1, i.techs))} houses a day each.`);
  if (i.kind === "revenue" && planShare > 0 && reachable) steps.push(`Offer a plan at every house. Each plan you sign adds about ${money(avg * newVisitsPerPlanYear / planShare)} a year that comes back without a new quote.`);
  const next = walls.find((w) => w.status === "now");
  if (next) steps.push(`Get past the ${money(next.cents)} a month wall: ${next.how[0].charAt(0).toLowerCase()}${next.how[0].slice(1)}.`);

  return {
    openMonths,
    yearlyCents: revenue,
    monthlyCents: monthly,
    arrCents: arr,
    retainedArrCents: retainedArr,
    newArrCents: customers * arrPerCustomer,
    fromPlansCents: fromPlans,
    fromJobsCents: fromJobs,
    reachable,
    customersPerYear: customers,
    customersPerMonth: customers / openMonths,
    newPlansPerYear: newPlans,
    newPlansPerMonth: newPlans / openMonths,
    oneTimePerYear: oneTime,
    quotesPerWeek,
    quotesPerDay: quotesPerWeek / days,
    visitsPerYear: visits,
    jobsPerWeek,
    jobsPerDay,
    techsNeeded,
    gap,
    walls,
    steps,
    math,
  };
}

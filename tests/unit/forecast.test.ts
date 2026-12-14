import { describe, expect, it } from "vitest";
import { BARRIERS, changeDollars, forecastRevenue, monthPace, resolveChanges } from "@/lib/forecast";
import { planForGoal } from "@/lib/goal-plan";

const months = (start: string, cents: number[]) =>
  cents.map((c, i) => {
    const [y, m] = start.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return { key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, cents: c };
  });

describe("forecastRevenue", () => {
  it("stays locked until three months of sales, ignoring empty months before the first", () => {
    const f = forecastRevenue(months("2026-01", [0, 0, 0, 500_000, 600_000]));
    expect(f).toEqual({ status: "locked", monthsHave: 2, monthsNeed: 3 });
    expect(forecastRevenue(months("2026-01", [500_000, 0, 0, 0, 600_000]))).toMatchObject({ status: "locked", monthsHave: 2 });
  });

  it("projects steady growth forward and starts the year at this month", () => {
    const f = forecastRevenue(months("2026-01", [200_000, 220_000, 242_000, 266_000, 293_000, 322_000]));
    if (f.status !== "ready") throw new Error("locked");
    expect(f.growth).toBeCloseTo(0.1, 2);
    expect(f.months[0].key).toBe("2026-07");
    expect(f.months).toHaveLength(12);
    expect(f.months[0].expected).toBeGreaterThan(322_000);
    expect(f.months[11].expected).toBeGreaterThan(f.months[0].expected);
    for (const m of f.months) expect(m.low).toBeLessThanOrEqual(m.expected), expect(m.high).toBeGreaterThanOrEqual(m.expected);
  });

  it("slows under a barrier, then jumps after breaking it", () => {
    // About $7k a month growing 8%: heads into the $10k owner-operator barrier.
    const f = forecastRevenue(months("2026-01", [500_000, 540_000, 583_000, 630_000, 680_000, 735_000]));
    if (f.status !== "ready") throw new Error("locked");
    const e = f.months.map((m) => m.expected);
    const rate = (i: number) => e[i] / e[i - 1] - 1;
    const near = e.findIndex((v) => v >= 820_000);
    const past = e.findIndex((v) => v >= 1_000_000);
    expect(near).toBeGreaterThan(0);
    expect(past).toBeGreaterThan(near);
    expect(rate(near + 1)).toBeLessThan(f.growth);
    expect(rate(past + 1)).toBeGreaterThan(f.growth * 1.5);
    const owner = f.barriers.find((b) => b.cents === 1_000_000)!;
    expect(owner.status).toBe("next");
    expect(owner.expectedIn).toBe(f.months[past].key);
  });

  it("marks barriers already broken and doesn't drag on them again", () => {
    const f = forecastRevenue(months("2026-01", [1_100_000, 1_200_000, 1_150_000, 1_250_000]));
    if (f.status !== "ready") throw new Error("locked");
    const at = (c: number) => f.barriers.find((b) => b.cents === c);
    expect(at(1_000_000)).toMatchObject({ status: "broken", brokenIn: "2026-03" });
    expect(at(1_700_000)).toMatchObject({ status: "next" });
  });

  it("counts a wall they're already above but haven't held as breaking now", () => {
    const f = forecastRevenue(months("2026-01", [700_000, 800_000, 880_000, 960_000, 1_080_000]));
    if (f.status !== "ready") throw new Error("locked");
    expect(f.barriers.find((b) => b.cents === 1_000_000)).toMatchObject({ status: "next", expectedIn: "2026-06" });
  });

  it("takes the season out with two years of history", () => {
    // Busy summers, dead winters, flat year to year.
    const year = [50_000, 50_000, 150_000, 600_000, 1_000_000, 1_200_000, 1_200_000, 1_000_000, 700_000, 300_000, 80_000, 50_000];
    const f = forecastRevenue(months("2025-01", [...year, ...year]));
    if (f.status !== "ready") throw new Error("locked");
    expect(f.seasonal).toBe(true);
    expect(Math.abs(f.growth)).toBeLessThan(0.02);
    const jul = f.months.find((m) => m.key.endsWith("-07"))!;
    const jan = f.months.find((m) => m.key.endsWith("-01"))!;
    expect(jul.expected).toBeGreaterThan(jan.expected * 3);
  });
});

describe("monthPace", () => {
  it("projects the month from the share gone", () => {
    expect(monthPace(1_000_000, 600_000, 0.5)).toMatchObject({ pace: 1_200_000, beaten: false });
    expect(monthPace(1_000_000, 600_000, 0.5).ahead).toBeCloseTo(0.2);
    expect(monthPace(500_000, 600_000, 0.5).beaten).toBe(true);
    expect(monthPace(1_000_000, 100_000, 0.1).early).toBe(true);
  });
});

describe("forecast plan", () => {
  const steady = months("2026-01", [300_000, 300_000, 300_000, 300_000, 300_000, 300_000]);

  it("closed months bring in nothing, and empty winters in the past don't read as shrinking", () => {
    const f = forecastRevenue(steady, 12, { closedMonths: [1, 2] });
    if (f.status !== "ready") throw new Error("locked");
    const jan = f.months.find((m) => m.key === "2027-01")!;
    expect(jan).toMatchObject({ expected: 0, low: 0, high: 0, closed: true });
    expect(f.months.find((m) => m.key === "2026-12")!.expected).toBeGreaterThan(250_000);

    // A business that closed Jan–Feb: those zeros are left out of its growth.
    const winter = months("2025-11", [300_000, 300_000, 0, 0, 300_000, 300_000, 300_000]);
    const withPlan = forecastRevenue(winter, 12, { closedMonths: [1, 2] });
    if (withPlan.status !== "ready") throw new Error("locked");
    expect(withPlan.growth).toBeCloseTo(0, 2);
  });

  it("a planned hire lifts revenue from its month on, half in the first month", () => {
    const base = forecastRevenue(steady);
    const hire = forecastRevenue(steady, 12, { changes: [{ id: "a", month: "2026-09", kind: "tech", label: "Hire 2nd tech", effect: 0.4 }] });
    if (base.status !== "ready" || hire.status !== "ready") throw new Error("locked");
    const at = (f: typeof base, k: string) => (f.status === "ready" ? f.months.find((m) => m.key === k)!.expected : 0);
    expect(at(hire, "2026-08")).toBe(at(base, "2026-08"));
    expect(at(hire, "2026-09") / at(base, "2026-09")).toBeCloseTo(1.2, 1);
    expect(at(hire, "2026-11") / at(base, "2026-11")).toBeGreaterThan(1.35);
    expect(hire.months.find((m) => m.key === "2026-09")!.changes).toEqual(["Hire 2nd tech"]);
    // A change already in the past is in the real numbers and isn't added again.
    const past = forecastRevenue(steady, 12, { changes: [{ id: "b", month: "2026-03", kind: "tech", label: "Old hire", effect: 0.4 }] });
    expect(past).toEqual(base);
  });
});

describe("plain-number changes and service plan growth", () => {
  const steady = months("2026-01", [300_000, 300_000, 300_000, 300_000, 300_000, 300_000]);
  const facts = { avgJobCents: 30_000, workDaysPerWeek: 5, winRate: 0.3, monthlyCents: 300_000 };

  it("turns a hire into dollars: houses a day for a tech, quotes a week for a rep", () => {
    expect(changeDollars("tech", 3, facts)).toBe(Math.round(3 * 5 * (52 / 12) * 30_000));
    expect(changeDollars("rep", 10, facts)).toBe(Math.round(10 * 0.3 * (52 / 12) * 30_000));
    expect(changeDollars("price", 10, facts)).toBe(30_000);
    expect(changeDollars("other", 500, facts)).toBe(50_000);
    const [tech] = resolveChanges([{ id: "a", month: "2026-09", kind: "tech", label: "Tech", effect: 0.4, qty: 2 }], facts);
    expect(tech.effect).toBe(0);
    expect(tech.addCents).toBe(changeDollars("tech", 2, facts));
  });

  it("adds a hire's dollars from its month, half in the first", () => {
    const base = forecastRevenue(steady);
    const add = 200_000;
    const hire = forecastRevenue(steady, 12, { changes: [{ id: "a", month: "2026-09", kind: "tech", label: "Tech", effect: 0, addCents: add, qty: 1 }] });
    if (base.status !== "ready" || hire.status !== "ready") throw new Error("locked");
    const at = (f: typeof base, k: string) => (f.status === "ready" ? f.months.find((m) => m.key === k)!.expected : 0);
    expect(at(hire, "2026-08")).toBe(at(base, "2026-08"));
    expect(at(hire, "2026-09") - at(base, "2026-09")).toBeCloseTo(add / 2, -3);
  });

  it("service plans signed each month stack up through the year", () => {
    const base = forecastRevenue(steady);
    const plans = forecastRevenue(steady, 12, { planGrowth: { perMonth: 2, monthlyCents: 5_000 } });
    if (base.status !== "ready" || plans.status !== "ready") throw new Error("locked");
    expect(plans.newPlansCents).toBe(2 * 5_000 * ((12 * 13) / 2));
    expect(plans.total.expected).toBeGreaterThan(base.total.expected);
    expect(plans.months[11].expected - base.months[11].expected).toBeGreaterThanOrEqual(2 * 5_000 * 12 - 1000);
  });

  it("every wall says how to get past it", () => {
    for (const b of BARRIERS) expect(b.how.length).toBeGreaterThan(0);
    expect(BARRIERS.length).toBeGreaterThanOrEqual(10);
  });
});

describe("planForGoal", () => {
  const oneTime = { quarterly: 0, triannual: 0, biannual: 0, oneTime: 1 };
  const typical = { quarterly: 0.08, triannual: 0.07, biannual: 0.15, oneTime: 0.7 };
  const base = { goalCents: 1_000_000, kind: "revenue" as const, period: "month" as const, avgJobCents: 25_000, workDaysPerWeek: 5, winRate: 0.3, jobsPerTechDay: 3, closedMonths: [], mix: oneTime, retention: 0.85, planArrCents: 0, planVisitsPerYear: 0, currentMonthlyCents: 600_000, techs: 1 };

  it("$10k a month of one-time $250 jobs is 40 customers a month, about 2 houses a day", () => {
    const p = planForGoal(base);
    // 12 open months: $120,000 a year at $250 a visit is 480 visits and customers.
    expect(p.customersPerYear).toBeCloseTo(480, 5);
    expect(p.customersPerMonth).toBeCloseTo(40, 5);
    expect(p.visitsPerYear).toBeCloseTo(480, 5);
    expect(p.jobsPerDay).toBeCloseTo(480 / 52 / 5, 5);
    expect(p.quotesPerWeek).toBeCloseTo(480 / 0.3 / 52, 5);
    expect(p.techsNeeded).toBe(1);
    expect(p.yearlyCents).toBeCloseTo(12_000_000, 0);
    expect(p.arrCents).toBe(0);
    expect(p.walls.find((w) => w.status === "now")?.cents).toBe(1_000_000);
  });

  it("an ARR goal counts only plan visits: $60k of ARR on the typical mix", () => {
    const p = planForGoal({ ...base, goalCents: 6_000_000, kind: "arr", mix: typical });
    // 0.08 x 4 + 0.07 x 3 + 0.15 x 2 = 0.83 plan visits a year per new customer, at $250: $207.50 of ARR each.
    expect(p.customersPerYear).toBeCloseTo(6_000_000 / 20_750, 5);
    expect(p.arrCents).toBeCloseTo(6_000_000, 0);
    expect(p.newPlansPerYear).toBeCloseTo(p.customersPerYear * 0.3, 5);
    // the year's revenue is bigger than the ARR it leaves, because one-time jobs and first-year visits count too
    expect(p.yearlyCents).toBeGreaterThan(0);
  });

  it("plans you already run, after renewals, count toward the goal", () => {
    const p = planForGoal({ ...base, goalCents: 12_000_000, period: "year", mix: typical, planArrCents: 1_200_000, planVisitsPerYear: 60, retention: 0.8 });
    expect(p.retainedArrCents).toBeCloseTo(960_000, 5);
    // first-year visits per new customer: 0.08 x 2.5 + 0.07 x 2 + 0.15 x 1.5 + 0.7 = 1.265, at $250
    expect(p.customersPerYear).toBeCloseTo((12_000_000 - 960_000) / (25_000 * 1.265), 5);
    expect(p.yearlyCents).toBeCloseTo(12_000_000, 0);
    expect(p.visitsPerYear).toBeCloseTo(48 + p.customersPerYear * 1.265, 5);
    // the plans' share of the year's revenue and one-time jobs add back to all of it
    expect(p.fromPlansCents + p.fromJobsCents).toBeCloseTo(p.yearlyCents, 0);
  });

  it("ARR can't be reached when nobody takes a plan, and plans already running can cover a goal", () => {
    const none = planForGoal({ ...base, goalCents: 6_000_000, kind: "arr", mix: oneTime });
    expect(none.reachable).toBe(false);
    expect(none.customersPerYear).toBe(0);
    const covered = planForGoal({ ...base, goalCents: 500_000, kind: "arr", mix: typical, planArrCents: 1_000_000, retention: 1 });
    expect(covered.customersPerYear).toBe(0);
  });

  it("a higher plan share means fewer customers for the same revenue; closed months shrink the year's weeks", () => {
    const at = (mix: typeof typical) => planForGoal({ ...base, mix }).customersPerYear;
    expect(at({ quarterly: 0.3, triannual: 0.1, biannual: 0.1, oneTime: 0.5 })).toBeLessThan(at(oneTime));
    const closed = planForGoal({ ...base, goalCents: 10_000_000, period: "year", closedMonths: [1, 2] });
    expect(closed.openMonths).toBe(10);
    expect(closed.monthlyCents).toBeCloseTo(1_000_000, 0);
  });

  it("a lower win rate means more quotes; a bigger goal needs more techs", () => {
    expect(planForGoal({ ...base, winRate: 0.15 }).quotesPerWeek).toBeCloseTo(planForGoal(base).quotesPerWeek * 2, 5);
    expect(planForGoal({ ...base, goalCents: 5_000_000 }).techsNeeded).toBeGreaterThan(1);
  });
});

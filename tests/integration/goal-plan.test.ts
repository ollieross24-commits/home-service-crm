import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { growthFacts } from "@/server/domain/dashboard";
import { setGoalPlan } from "@/server/domain/organizations";
import { addMember, createOrgWithOwner } from "../support/factories";

describe("goal planner settings", () => {
  it("starts at a 30% win rate, keeps the owner's numbers, and sets the dashboard goal", async () => {
    const o = await createOrgWithOwner("Goal Co");
    let f = await growthFacts(o.actor);
    expect(f.winRate).toBe(0.3);
    // The typical mix: 3 in 10 new customers take a plan, averaging 0.83 / 0.3 plan visits a year at the average job.
    expect(f.planWinRate).toBeCloseTo(0.3, 10);
    expect(f.avgPlanMonthlyCents).toBe(Math.round((30_000 * (0.83 / 0.3)) / 12));
    expect(f.retention).toBe(0.85);
    expect(f.planArrCents).toBe(0);
    expect(f.planVisitsPerYear).toBe(0);
    expect(f.workDaysPerWeek).toBe(5);
    expect(f.techs).toBe(1);

    const r = await setGoalPlan(o.actor, { goalCents: 12_000_000, period: "year", winRate: 0.4, workDaysPerWeek: 6, jobsPerTechDay: "", avgJobCents: 35_000, mix: { quarterly: 0.2, triannual: 0.1, biannual: 0.2, oneTime: 0.5 }, retention: 0.9, answers: { quotes: "3to9" } } as never);
    expect(r.ok).toBe(true);
    f = await growthFacts(o.actor);
    // 0.2 x 4 + 0.1 x 3 + 0.2 x 2 = 1.5 plan visits a year per new customer, 0.5 of them take a plan: 3 visits a plan.
    expect(f).toMatchObject({ winRate: 0.4, workDaysPerWeek: 6, jobsPerTechDay: 3, avgJobCents: 35_000, retention: 0.9, avgPlanMonthlyCents: Math.round((35_000 * 3) / 12) });
    expect(f.planWinRate).toBeCloseTo(0.5, 10);
    const [org] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, o.actor.organizationId));
    expect(org.settings.monthlyRevenueGoalCents).toBe(1_000_000);

    // Saving the goal again without answers keeps the ones already saved; an ARR goal leaves the dashboard ring alone.
    await setGoalPlan(o.actor, { goalCents: 5_000_000, kind: "arr" } as never);
    const [after] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, o.actor.organizationId));
    expect(after.settings.goalPlan?.answers).toEqual({ quotes: "3to9" });
    expect(after.settings.monthlyRevenueGoalCents).toBe(1_000_000);

    const tech = await addMember(o.actor, "technician", "Tia Tech");
    expect((await setGoalPlan(tech.actor, { goalCents: 1 } as never)).ok).toBe(false);
    expect((await setGoalPlan(o.actor, { winRate: 3 } as never)).ok).toBe(false);
    expect((await setGoalPlan(o.actor, { retention: 1.5 } as never)).ok).toBe(false);
    expect((await setGoalPlan(o.actor, { mix: { quarterly: 0, triannual: 0, biannual: 0, oneTime: 0 } } as never)).ok).toBe(false);
  });
});

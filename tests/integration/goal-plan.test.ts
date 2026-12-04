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
    expect(f.workDaysPerWeek).toBe(5);
    expect(f.techs).toBe(1);

    const r = await setGoalPlan(o.actor, { goalCents: 12_000_000, period: "year", winRate: 0.4, workDaysPerWeek: 6, jobsPerTechDay: "", avgJobCents: 35_000, plansPerMonth: 3 } as never);
    expect(r.ok).toBe(true);
    f = await growthFacts(o.actor);
    expect(f).toMatchObject({ winRate: 0.4, workDaysPerWeek: 6, jobsPerTechDay: 3, avgJobCents: 35_000, plansPerMonth: 3 });
    const [org] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, o.actor.organizationId));
    expect(org.settings.monthlyRevenueGoalCents).toBe(1_000_000);

    const tech = await addMember(o.actor, "technician", "Tia Tech");
    expect((await setGoalPlan(tech.actor, { goalCents: 1 } as never)).ok).toBe(false);
    expect((await setGoalPlan(o.actor, { winRate: 3 } as never)).ok).toBe(false);
  });
});

import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { growthFacts } from "@/server/domain/dashboard";
import { GrowthPlanEditor } from "./editor";
import { GoalPlanner } from "./goal-planner";

export const metadata: Metadata = { title: "Goals & growth" };

export default async function GrowthPlanPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const [[o], facts] = await Promise.all([systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId)), growthFacts(actor)]);
  const plan = o?.settings.forecastPlan ?? {};
  const goal = o?.settings.goalPlan ?? {};
  const canEdit = can(actor, "settings.manage");
  const closedMonths = plan.closedMonths ?? [];
  return (
    <div className="space-y-5">
      <GoalPlanner facts={facts} saved={{ goalCents: goal.goalCents ?? o?.settings.monthlyRevenueGoalCents ?? null, kind: goal.kind ?? "revenue", period: goal.period ?? "month", answers: goal.answers ?? {} }} closedMonths={closedMonths} canEdit={canEdit} currency={actor.currency} />
      <GrowthPlanEditor
        initial={{ closedMonths, changes: plan.changes ?? [] }}
        facts={{ avgJobCents: facts.avgJobCents, workDaysPerWeek: facts.workDaysPerWeek, winRate: facts.winRate, monthlyCents: facts.monthlyCents }}
        canEdit={canEdit}
      />
    </div>
  );
}

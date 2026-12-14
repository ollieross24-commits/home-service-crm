"use server";
import { requireActor } from "@/server/auth/context";
import { setForecastPlan, setGoalPlan, setGrowthAnswers } from "@/server/domain/organizations";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveGrowthPlanAction(plan: { closedMonths: number[]; changes: unknown[] }): Promise<ActionState> {
  return safeAction(async () => fromResult(await setForecastPlan(await requireActor(), plan as never), "Plan saved", ["/settings/growth", "/dashboard"]));
}

export async function saveGoalPlanAction(goal: {
  goalCents: number;
  kind: "revenue" | "arr";
  period: "month" | "year";
  winRate: number;
  workDaysPerWeek: number;
  jobsPerTechDay: number;
  avgJobCents: number;
  mix: { quarterly: number; triannual: number; biannual: number; oneTime: number };
  retention: number;
}): Promise<ActionState> {
  return safeAction(async () => fromResult(await setGoalPlan(await requireActor(), goal as never), "Goal saved", ["/settings/growth", "/dashboard"]));
}

export async function saveGrowthAnswersAction(answers: Record<string, string>): Promise<ActionState> {
  return safeAction(async () => fromResult(await setGrowthAnswers(await requireActor(), { answers }), "Answers saved", ["/settings/growth"]));
}

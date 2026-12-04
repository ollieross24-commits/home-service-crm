"use server";
import { requireActor } from "@/server/auth/context";
import { setForecastPlan } from "@/server/domain/organizations";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveGrowthPlanAction(plan: { closedMonths: number[]; changes: unknown[] }): Promise<ActionState> {
  return safeAction(async () => fromResult(await setForecastPlan(await requireActor(), plan as never), "Plan saved", ["/settings/growth", "/dashboard"]));
}

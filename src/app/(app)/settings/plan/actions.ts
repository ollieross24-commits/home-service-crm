"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import { choosePlan, setPlanCancelled } from "@/server/domain/billing";
import type { ActionState } from "@/lib/action-state";

export async function cancelPlanAction(): Promise<ActionState> {
  return safeAction(async () => {
    await setPlanCancelled(await requireActor(), true);
    revalidatePath("/settings/plan");
    return { ok: true, message: "Plan cancelled. It stops at the end of this billing period.", at: Date.now() };
  });
}

export async function resumePlanAction(): Promise<ActionState> {
  return safeAction(async () => {
    await setPlanCancelled(await requireActor(), false);
    revalidatePath("/settings/plan");
    return { ok: true, message: "Your plan keeps going", at: Date.now() };
  });
}

export async function choosePlanAction(key: string): Promise<ActionState> {
  return safeAction(async () => {
    const plan = await choosePlan(await requireActor(), key);
    revalidatePath("/settings/plan");
    return { ok: true, message: `You're on ${plan.name.replace(/^Service · /, "")}`, at: Date.now() };
  });
}

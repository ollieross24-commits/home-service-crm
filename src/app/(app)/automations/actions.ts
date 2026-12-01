"use server";
import { requireActor } from "@/server/auth/context";
import { cancelRun, updateAutomation } from "@/server/domain/automations";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveAutomationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    return fromResult(await updateAutomation(await requireActor(), { ...(o as Record<string, string>), enabled: o.enabled === true } as never), o.enabled === true ? "Automation on" : "Saved (off)", "/automations");
  });
}

export async function cancelRunAction(id: string) {
  return fromResult(await cancelRun(await requireActor(), { id }), "Cancelled", "/automations");
}

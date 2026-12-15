"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { activateVersion, cancelRun, deleteVersion, saveAutomationFlow, sendTest, setAutomationAudience, toggleAutomation, updateAutomation } from "@/server/domain/automations";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import type { Flow, SendMessage } from "@/lib/automation-flow";

export async function saveAutomationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    return fromResult(await updateAutomation(await requireActor(), { ...(o as Record<string, string>), enabled: o.enabled === true } as never), o.enabled === true ? "Automation on" : "Saved (off)", "/automations");
  });
}

export async function cancelRunAction(id: string) {
  return fromResult(await cancelRun(await requireActor(), { id }), "Cancelled", "/automations");
}

export async function toggleAutomationAction(id: string, enabled: boolean) {
  return fromResult(await toggleAutomation(await requireActor(), { id, enabled }), enabled ? "Automation on" : "Automation off", "/automations");
}

export async function saveAutomationFlowAction(input: { automationId: string; trigger: { enabled: boolean; hours: number } | null; version: { id: string | null; name: string; flow: Flow } | null }) {
  const r = await saveAutomationFlow(await requireActor(), input);
  revalidatePath("/automations");
  return fromResult(r, "Saved") as ReturnType<typeof fromResult> & { data?: { versionId: string | null } };
}

export async function activateVersionAction(automationId: string, versionId: string) {
  const r = await activateVersion(await requireActor(), { automationId, versionId });
  revalidatePath("/automations");
  return fromResult(r, "Live");
}

export async function deleteVersionAction(automationId: string, versionId: string) {
  const r = await deleteVersion(await requireActor(), { automationId, versionId });
  revalidatePath("/automations");
  return fromResult(r, "Deleted");
}

export async function sendTestAction(automationId: string, message: SendMessage) {
  return sendTest(await requireActor(), automationId, message);
}

export async function setAudienceAction(id: string, trades: string[], plan: "any" | "plan" | "one_time") {
  const r = await setAutomationAudience(await requireActor(), { id, trades, plan } as never);
  revalidatePath("/automations");
  return fromResult(r, "Saved");
}

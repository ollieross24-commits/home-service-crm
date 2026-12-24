"use server";
import { revalidatePath } from "next/cache";
import { can } from "@/server/domain/_core/actor";
import { requireActor } from "@/server/auth/context";
import { enableQuoCallEvents } from "@/server/integrations/sms/quo-connect";
import { saveLeadResponse } from "@/server/domain/lead-response";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

/** Settings → Lead response: the owner alert, the speed-to-lead text and the missed-call text. */
export async function saveLeadResponseAction(input: unknown): Promise<ActionState> {
  return safeAction(async () => {
    const r = fromResult(await saveLeadResponse(await requireActor(), input as never), "Saved");
    revalidatePath("/settings/lead-response");
    return r;
  });
}

/** Turns on Quo call events for a business that connected Quo earlier. */
export async function enableCallEventsAction(): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    if (!can(actor, "settings.manage")) return { ok: false, message: "You can't change this", at: Date.now() };
    await enableQuoCallEvents(actor.organizationId);
    revalidatePath("/settings/lead-response");
    return { ok: true, message: "Call events are on", at: Date.now() };
  });
}

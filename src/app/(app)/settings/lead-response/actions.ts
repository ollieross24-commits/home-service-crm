"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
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

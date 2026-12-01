"use server";
import { requireActor } from "@/server/auth/context";
import { saveNumber } from "@/server/domain/inbox";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveNumberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveNumber(await requireActor(), formObject(fd) as never), "Number added", "/settings/integrations"));
}

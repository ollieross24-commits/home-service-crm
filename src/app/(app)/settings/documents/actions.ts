"use server";
import { requireActor } from "@/server/auth/context";
import { setDocumentStyle } from "@/server/domain/organizations";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveDocumentStyleAction(input: Record<string, string | boolean>): Promise<ActionState> {
  return safeAction(async () => fromResult(await setDocumentStyle(await requireActor(), input as never), "Saved", ["/settings/documents", "/invoices", "/estimates"]));
}

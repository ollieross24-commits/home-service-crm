"use server";
import { requireActor } from "@/server/auth/context";
import { createMcpLink, revokeMcpLink, setMcpLinkChanges } from "@/server/domain/mcp/links";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function createMcpLinkAction(name: string, allowChanges: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await createMcpLink(await requireActor(), { name, allowChanges }), "Link made", "/settings/connect-ai"));
}

export async function revokeMcpLinkAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await revokeMcpLink(await requireActor(), { id }), "Link turned off", "/settings/connect-ai"));
}

export async function setMcpLinkChangesAction(id: string, allowChanges: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await setMcpLinkChanges(await requireActor(), { id, allowChanges }), "Saved", "/settings/connect-ai"));
}

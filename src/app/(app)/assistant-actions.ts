"use server";
import { requireActor } from "@/server/auth/context";
import { approve, ask, conversation, decline, newConversation } from "@/server/domain/ai/assistant";
import { safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const ok = (data?: unknown): ActionState => ({ ok: true, at: Date.now(), data });

export async function loadChatAction(): Promise<ActionState> {
  return safeAction(async () => ok(await conversation(await requireActor())));
}
export async function askAction(text: string): Promise<ActionState> {
  return safeAction(async () => ok(await ask(await requireActor(), String(text))));
}
export async function approveCardAction(id: string): Promise<ActionState> {
  return safeAction(async () => ok(await approve(await requireActor(), String(id))));
}
export async function declineCardAction(id: string): Promise<ActionState> {
  return safeAction(async () => ok(await decline(await requireActor(), String(id))));
}
export async function newChatAction(): Promise<ActionState> {
  return safeAction(async () => ok(await newConversation(await requireActor())));
}

"use server";
import { requireActor } from "@/server/auth/context";
import { draftReply, draftReviewReply, summarizeProspect } from "@/server/domain/ai";
import { safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const text = (t: string): ActionState => ({ ok: true, at: Date.now(), data: { text: t } });

export async function draftReplyAction(conversationId: string): Promise<ActionState> {
  return safeAction(async () => text(await draftReply(await requireActor(), String(conversationId))));
}
export async function draftReviewReplyAction(reviewId: string): Promise<ActionState> {
  return safeAction(async () => text(await draftReviewReply(await requireActor(), String(reviewId))));
}
export async function summarizeProspectAction(prospectId: string): Promise<ActionState> {
  return safeAction(async () => text(await summarizeProspect(await requireActor(), String(prospectId))));
}

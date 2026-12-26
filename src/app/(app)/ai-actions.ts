"use server";
import { requireActor } from "@/server/auth/context";
import { draftReply, draftToProspect, draftReviewReply, summarizeProspect, type Draft } from "@/server/domain/ai";
import { safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const text = (d: Draft): ActionState => ({ ok: true, at: Date.now(), data: d });

export async function draftReplyAction(conversationId: string): Promise<ActionState> {
  return safeAction(async () => text(await draftReply(await requireActor(), String(conversationId))));
}
export async function draftReviewReplyAction(reviewId: string): Promise<ActionState> {
  return safeAction(async () => text(await draftReviewReply(await requireActor(), String(reviewId))));
}
export async function summarizeProspectAction(prospectId: string): Promise<ActionState> {
  return safeAction(async () => text(await summarizeProspect(await requireActor(), String(prospectId))));
}
export async function draftToProspectAction(prospectId: string, channel: "email" | "sms"): Promise<ActionState> {
  return safeAction(async () => text(await draftToProspect(await requireActor(), String(prospectId), channel === "email" ? "email" : "sms")));
}

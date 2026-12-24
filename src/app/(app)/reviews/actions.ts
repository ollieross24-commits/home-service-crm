"use server";
import { requireActor } from "@/server/auth/context";
import { askForReview, markHandled, replyToReview, saveReviewSettings, saveWall, showWords } from "@/server/domain/reviews";
import { fromResult, safeAction } from "@/server/actions/run";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";

export async function askAction(v: { customerId: string; channel: "sms" | "email"; again: boolean }): Promise<ActionState> {
  return safeAction(async () => {
    await askForReview(await requireActor(), v);
    revalidatePath("/reviews");
    return { ok: true, message: "Review request sent", at: Date.now() };
  });
}
export async function handledAction(id: string, handled: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await markHandled(await requireActor(), { id, handled }), handled ? "Marked as sorted" : "Reopened", ["/reviews"]));
}
export async function saveReviewSettingsAction(v: { googleReviewUrl: string; starsFirst: boolean }): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveReviewSettings(await requireActor(), v), "Saved", ["/reviews", "/automations"]));
}
export async function saveWallAction(v: { on: boolean; dark: boolean }): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveWall(await requireActor(), v), "Saved", ["/reviews"]));
}
export async function showWordsAction(v: { id: string; show: boolean; quoteAt: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await showWords(await requireActor(), v), v.show ? "On your website" : "Taken off your website", ["/reviews"]));
}
export async function replyAction(id: string, body: string): Promise<ActionState> {
  return safeAction(async () => {
    await replyToReview(await requireActor(), id, body);
    return { ok: true, message: "Text sent", at: Date.now() };
  });
}

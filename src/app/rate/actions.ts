"use server";
import { googleLinkFor, leaveNote, leaveWords, rate, rateFromLink, takeBackWords } from "@/server/domain/reviews";
import { clientIp } from "@/server/security/rate-limit";
import { safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const ok = (data?: unknown): ActionState => ({ ok: true, at: Date.now(), data });

export async function rateAction(token: string, rating: number): Promise<ActionState> {
  return safeAction(async () => ok(await rate(String(token), rating, { ip: await clientIp() })));
}
export async function rateFromLinkAction(slug: string, rating: number): Promise<ActionState> {
  return safeAction(async () => ok(await rateFromLink(String(slug), rating, { ip: await clientIp() })));
}
export async function leaveNoteAction(token: string, input: { comment: string; wantsContact: boolean; name: string; contact: string }): Promise<ActionState> {
  return safeAction(async () => {
    await leaveNote(String(token), input, { ip: await clientIp() });
    return ok();
  });
}
export async function leaveWordsAction(token: string, input: { quote: string; name: string }): Promise<ActionState> {
  return safeAction(async () => ok(await leaveWords(String(token), input, { ip: await clientIp() })));
}
export async function takeBackWordsAction(token: string): Promise<ActionState> {
  return safeAction(async () => {
    await takeBackWords(String(token));
    return ok();
  });
}
/** Records that they went on to Google, then the browser opens the link itself. */
export async function toGoogleAction(token: string): Promise<void> {
  await googleLinkFor(String(token)).catch(() => null);
}

"use server";
import { revalidatePath } from "next/cache";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { buyerCardPage, buyerStop } from "@/server/domain/outbound";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

/** Each of these asks Stripe something, so nobody can press them all day. */
async function slow(token: string) {
  if (!(await rateLimit(`plan:${(await clientIp()) ?? "none"}`, 20, 3600)) || !(await rateLimit(`plan:one:${token.slice(0, 80)}`, 12, 3600))) throw precondition("That's a lot of tries. Wait a few minutes and try again.");
}

export async function stopPlanAction(token: string, stop: boolean): Promise<ActionState> {
  return safeAction(async () => {
    const t = String(token);
    await slow(t);
    await buyerStop(t, stop === true);
    revalidatePath(`/order/${t}`);
    return { ok: true, at: Date.now() };
  });
}
export async function changeCardAction(token: string): Promise<ActionState> {
  return safeAction(async () => {
    const t = String(token);
    await slow(t);
    return { ok: true, at: Date.now(), data: await buyerCardPage(t) };
  });
}

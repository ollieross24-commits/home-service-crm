"use server";
import { startGiftPurchase, type GiftPurchaseInput } from "@/server/domain/gift-certificates/online";
import { clientIp } from "@/server/security/rate-limit";
import { safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

/** Starts a purchase and hands back the Stripe checkout link for the browser to open. */
export async function startGiftPurchaseAction(slug: string, input: GiftPurchaseInput): Promise<ActionState> {
  return safeAction(async () => {
    const r = await startGiftPurchase(slug, input, { ip: await clientIp() });
    return { ok: true, at: Date.now(), data: r };
  });
}

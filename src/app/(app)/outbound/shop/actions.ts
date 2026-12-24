"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import * as o from "@/server/domain/outbound";
import type { ActionState } from "@/lib/action-state";

const ok = (message: string | undefined, data?: unknown): ActionState => {
  revalidatePath("/outbound/shop", "layout");
  return { ok: true, message, data, at: Date.now() };
};

export async function saveShopAction(v: Parameters<typeof o.saveShop.orThrow>[1]): Promise<ActionState> {
  return safeAction(async () => ok("Shop saved", await o.saveShop.orThrow(await requireActor(), v)));
}
export async function setShopLiveAction(live: boolean): Promise<ActionState> {
  return safeAction(async () => (await o.setShopLive.orThrow(await requireActor(), { live }), ok(live ? "Your shop is open" : "Your shop is closed. Links to single products still work")));
}
/** `quiet` when saving is only a step on the way to putting it on sale. */
export async function saveProductAction(v: o.ProductInput, quiet = false): Promise<ActionState> {
  return safeAction(async () => ok(quiet ? undefined : "Saved", await o.saveProduct.orThrow(await requireActor(), v)));
}
export async function setProductLiveAction(id: string, live: boolean): Promise<ActionState> {
  return safeAction(async () => (await o.setProductLive.orThrow(await requireActor(), { id, live }), ok(live ? "It's on sale" : "Off sale. Nobody can buy it")));
}
export async function moveProductAction(id: string, by: -1 | 1): Promise<ActionState> {
  return safeAction(async () => (await o.moveProduct.orThrow(await requireActor(), { id, by }), ok(undefined)));
}
export async function deleteProductAction(id: string): Promise<ActionState> {
  return safeAction(async () => (await o.deleteProduct.orThrow(await requireActor(), { id }), ok("Product deleted")));
}
export async function saveCouponAction(v: Parameters<typeof o.saveCoupon.orThrow>[1]): Promise<ActionState> {
  return safeAction(async () => (await o.saveCoupon.orThrow(await requireActor(), v), ok("Code saved")));
}
export async function setCouponActiveAction(id: string, active: boolean): Promise<ActionState> {
  return safeAction(async () => (await o.setCouponActive.orThrow(await requireActor(), { id, active }), ok(active ? "The code works again" : "The code stopped working")));
}
export async function deleteCouponAction(id: string): Promise<ActionState> {
  return safeAction(async () => (await o.deleteCoupon.orThrow(await requireActor(), { id }), ok("Code deleted")));
}
export async function setOrderSentAction(id: string, sent: boolean): Promise<ActionState> {
  return safeAction(async () => (await o.setOrderSent.orThrow(await requireActor(), { id, sent }), ok(sent ? "Marked as sent" : "Marked as not sent")));
}
export async function clearOrderProblemAction(id: string): Promise<ActionState> {
  return safeAction(async () => (await o.clearOrderProblem.orThrow(await requireActor(), { id }), ok("Marked as sorted")));
}
const STOPPED = { end: "Stopped. They have it until the time they've paid for runs out", now: "Stopped right away", keep: "It goes on" };
export async function stopSubscriptionAction(id: string, how: "end" | "now" | "keep"): Promise<ActionState> {
  return safeAction(async () => (await o.stopSubscription(await requireActor(), { id, how }), ok(STOPPED[how])));
}
export async function checkSubscriptionAction(id: string): Promise<ActionState> {
  return safeAction(async () => (await o.checkSubscription(await requireActor(), id), ok("Up to date with Stripe")));
}
export async function resendOrderAction(id: string): Promise<ActionState> {
  return safeAction(async () => (await o.resendOrder(await requireActor(), id), ok("Receipt sent again")));
}

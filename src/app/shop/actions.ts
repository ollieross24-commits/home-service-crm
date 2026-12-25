"use server";
import { safeAction } from "@/server/actions/run";
import { cartProducts, checkCoupon, startOrder, type OrderInput } from "@/server/domain/outbound";
import { invalid, precondition } from "@/server/domain/_core/errors";
import { visitorBase } from "@/server/visitor-address";
import { viaCode } from "@/server/security/affiliate-cookie";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

const from = async () => (await clientIp()) ?? "none";
const busy = () => precondition("That's a lot of tries. Wait a few minutes, or call us.");

/** Somebody presses the button to pay. Anyone can call this, so it's limited per visitor and per shop. */
export async function startOrderAction(v: OrderInput & { site?: string }): Promise<ActionState> {
  return safeAction(async () => {
    // Only a robot fills in the hidden box.
    if (v?.site) throw invalid("That didn't go through. Try again.");
    if (!(await rateLimit(`order:${await from()}`, 12, 3600)) || !(await rateLimit(`order:all:${String(v?.shopId).slice(0, 40)}`, 200, 3600))) throw busy();
    return { ok: true, at: Date.now(), data: await startOrder(v, await viaCode(), new Date(), await visitorBase()) };
  });
}

export async function checkCouponAction(shopId: string, code: string): Promise<ActionState> {
  return safeAction(async () => {
    // Few enough that nobody can go through codes until one works.
    if (!(await rateLimit(`coupon:${await from()}`, 15, 3600)) || !(await rateLimit(`coupon:all:${String(shopId).slice(0, 40)}`, 200, 3600))) throw busy();
    return { ok: true, at: Date.now(), data: await checkCoupon(String(shopId), String(code).slice(0, 60)) };
  });
}

/** What's in somebody's cart, as it is right now. */
export async function cartAction(slug: string, ids: string[]): Promise<ActionState> {
  return safeAction(async () => {
    if (!(await rateLimit(`cart:${await from()}`, 300, 3600))) throw busy();
    const f = await cartProducts(String(slug), Array.isArray(ids) ? ids.map(String).slice(0, 40) : []);
    return { ok: true, at: Date.now(), data: f?.products ?? [] };
  });
}

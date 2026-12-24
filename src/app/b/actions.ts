"use server";
import { bookPublic, guestCancel, guestMove, isTaken, moveSlots, publicPlaces } from "@/server/domain/outbound/bookings";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { viaCode } from "@/server/security/affiliate-cookie";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";

/** Public booking pages. Anyone can call these, so each one is limited per visitor. */

const ip = async () => (await clientIp()) ?? "none";

export async function slotsAction(slug: string, from: string, to: string): Promise<{ at: string; left: number | null }[]> {
  if (!(await rateLimit(`slots:${await ip()}`, 60, 60))) throw new Error("Too many tries");
  return publicPlaces(String(slug), String(from), String(to));
}
export async function moveSlotsAction(token: string, from: string, to: string): Promise<string[]> {
  if (!(await rateLimit(`slots:${await ip()}`, 60, 60))) throw new Error("Too many tries");
  return moveSlots(String(token), String(from), String(to));
}

type Guest = Parameters<typeof bookPublic>[1];
export async function bookAction(slug: string, v: Guest & { site?: string }): Promise<ActionState> {
  return safeAction(async () => {
    // Only a robot fills in the hidden box.
    if (v.site) return { ok: true, at: Date.now(), data: { token: null } };
    const email = String(v.email ?? "").trim().toLowerCase();
    const phone = String(v.phone ?? "").replace(/\D/g, "").slice(-10);
    const ok = (await rateLimit(`book:${await ip()}`, 10, 3600)) && (await rateLimit(`book:to:${email.slice(0, 200)}`, 5, 86400)) && (!phone || (await rateLimit(`book:to:${phone}`, 5, 86400))) && (await rateLimit(`book:all:${String(slug).slice(0, 80)}`, 120, 3600));
    if (!ok) throw precondition("That's a lot of bookings. Try again later, or call us.");
    try {
      return { ok: true, at: Date.now(), data: await bookPublic(String(slug), v, await viaCode()) };
    } catch (e) {
      if (isTaken(e)) return { ok: false, at: Date.now(), message: (e as Error).message, data: { taken: true } };
      throw e;
    }
  });
}
export async function cancelMeetingAction(token: string, reason: string): Promise<ActionState> {
  return safeAction(async () => {
    if (!(await rateLimit(`meet:${await ip()}`, 20, 3600))) throw precondition("Too many changes. Call us instead.");
    await guestCancel(String(token), String(reason));
    revalidatePath(`/b/m/${token}`);
    return { ok: true, at: Date.now() };
  });
}
export async function moveMeetingAction(token: string, at: string): Promise<ActionState> {
  return safeAction(async () => {
    if (!(await rateLimit(`meet:${await ip()}`, 20, 3600))) throw precondition("Too many changes. Call us instead.");
    await guestMove(String(token), String(at));
    revalidatePath(`/b/m/${token}`);
    return { ok: true, at: Date.now() };
  });
}

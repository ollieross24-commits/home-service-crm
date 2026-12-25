"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import * as a from "@/server/domain/affiliates";
import type { ActionState } from "@/lib/action-state";

/** Every call checks again that the person owns the agency and Squall (see `guard` in domain/clients). */
const ok = (message: string, data?: unknown): ActionState => {
  revalidatePath("/outbound/affiliates", "layout");
  return { ok: true, message, data, at: Date.now() };
};

export async function saveProgramAction(v: Parameters<typeof a.saveProgram>[1]) {
  return safeAction(async () => (await a.saveProgram(await requireActor(), v), ok("Program saved")));
}
export async function saveAffiliateAction(v: Parameters<typeof a.saveAffiliate>[1]) {
  return safeAction(async () => ok(v.id ? "Saved" : `${String(v.name).trim()} added`, await a.saveAffiliate(await requireActor(), v)));
}
export async function setStatusAction(id: string, status: "active" | "paused" | "declined") {
  return safeAction(async () => {
    const { name } = await a.setAffiliateStatus(await requireActor(), id, status);
    return ok({ active: `${name}'s link counts now`, paused: `${name} is paused`, declined: `${name} was turned down` }[status]);
  });
}
export async function removeAffiliateAction(id: string) {
  return safeAction(async () => (await a.removeAffiliate(await requireActor(), id), ok("Removed")));
}
export async function newPortalLinkAction(id: string) {
  return safeAction(async () => ok("New link made. The old one stopped working.", await a.newPortalLink(await requireActor(), id)));
}
export async function setReferrerAction(clientAccountId: string, affiliateId: string | null) {
  return safeAction(async () => {
    await a.setReferrer(await requireActor(), clientAccountId, affiliateId);
    revalidatePath("/outbound/clients");
    return ok(affiliateId ? "Saved. Their next payments count." : "Credit taken off");
  });
}
export async function addAmountAction(v: Parameters<typeof a.addAmount>[1]) {
  return safeAction(async () => (await a.addAmount(await requireActor(), v), ok("Amount added")));
}
export async function voidCommissionAction(id: string, reason: string | null) {
  return safeAction(async () => (await a.voidCommission(await requireActor(), id, reason), ok(reason === null ? "Commission brought back" : "Commission cancelled")));
}
export async function recordPayoutAction(v: Parameters<typeof a.recordPayout>[1]) {
  return safeAction(async () => ok("Payout recorded", await a.recordPayout(await requireActor(), v)));
}
export async function undoPayoutAction(id: string) {
  return safeAction(async () => (await a.undoPayout(await requireActor(), id), ok("Payout undone. It's owed again.")));
}

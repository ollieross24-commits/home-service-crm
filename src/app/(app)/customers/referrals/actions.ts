"use server";
import { requireActor } from "@/server/auth/context";
import { markReferralRewarded, setReferralSettings } from "@/server/domain/referrals";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function setReferralSettingsAction(enabled: boolean, reward: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await setReferralSettings(await requireActor(), { enabled, reward }), "Saved", "/customers/referrals"));
}

export async function markRewardedAction(customerId: string, rewarded: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await markReferralRewarded(await requireActor(), { customerId, rewarded }), rewarded ? "Marked as thanked" : "Marked as not thanked yet", "/customers/referrals"));
}

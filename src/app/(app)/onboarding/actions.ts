"use server";
import { headers } from "next/headers";
import { requireActor } from "@/server/auth/context";
import { completeOnboardingItem, signOnboardingAgreements } from "@/server/domain/team/hub";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function completeOnboardingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd);
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || undefined;
    const res = await completeOnboardingItem(actor, {
      itemId: String(o.itemId ?? ""),
      signedName: o.signedName ? String(o.signedName) : undefined,
      ip,
    });
    return fromResult(res, o.signedName ? "Signed" : "Marked done", ["/onboarding", "/field", "/team"]);
  });
}

/** One printed name signs every agreement the person ticked. */
export async function signOnboardingAgreementsAction(input: { itemIds: string[]; signerName: string; signatureImage?: string }): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || undefined;
    const res = await signOnboardingAgreements(actor, { itemIds: input.itemIds, signedName: input.signerName, signatureImage: input.signatureImage, ip });
    return fromResult(res, "Signed", ["/onboarding", "/field", "/team"]);
  });
}

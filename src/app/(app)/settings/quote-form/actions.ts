"use server";
import { requireActor } from "@/server/auth/context";
import { archiveTrackingLink, createTrackingLink } from "@/server/domain/marketing/tracking";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function createTrackingLinkAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    return fromResult(await createTrackingLink(await requireActor(), { name: String(o.name ?? ""), offer: String(o.offer ?? "") }), "QR code created", "/settings/quote-form");
  });
}

export async function archiveTrackingLinkAction(id: string) {
  return fromResult(await archiveTrackingLink(await requireActor(), { id }), "Removed", "/settings/quote-form");
}

"use server";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const PAGES = ["/outbound/prospects", "/outbound/shop"];

export async function askToPayAction(v: Parameters<typeof o.askToPay.orThrow>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.askToPay(await requireActor(), v), undefined, PAGES));
}
export async function sendPayRequestAction(id: string, message: { channel: "email" | "sms"; subject: string; body: string } | null): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.sendPayRequest(await requireActor(), { id, message });
    const ok = r.status === "sent" || r.status === "shared";
    return fromResult({ ok: true, data: { ...r, ok } }, r.status === "sent" ? "Payment request sent" : undefined, PAGES);
  });
}
export async function cancelPayRequestAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    const { closed } = await o.cancelPayRequest(await requireActor(), id);
    return fromResult({ ok: true, data: null }, closed ? "Canceled. The link can't be paid any more" : "Canceled, but they may have just paid. If they did, you'll get an alert", PAGES);
  });
}

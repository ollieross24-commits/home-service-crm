"use server";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const HERE = ["/outbound/ads"];

export async function saveAdGoalsAction(v: Parameters<typeof o.saveAdGoals>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveAdGoals(await requireActor(), v), "Saved", HERE));
}
export async function adsPasswordAction(fresh: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.adsPassword(await requireActor(), { fresh }), fresh ? "New password made. The old one no longer works" : undefined, HERE));
}
export async function connectMetaAction(v: Parameters<typeof o.connectMeta>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.connectMeta(await requireActor(), v), "Connected. Meta gets the last few days first, then everything new", HERE));
}
export async function disconnectMetaAction(): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.disconnectMeta(await requireActor(), {}), "Disconnected. Nothing goes to Meta any more", HERE));
}
export async function testMetaAction(code: string): Promise<ActionState> {
  return safeAction(async () => {
    await o.testMeta(await requireActor(), String(code));
    return { ok: true, message: "Sent. It shows up under Test events in Meta", at: Date.now() };
  });
}

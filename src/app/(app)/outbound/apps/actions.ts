"use server";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const HERE = ["/outbound/apps"];
export type AppInput = Parameters<typeof o.saveApp>[1];

export async function saveAppAction(v: AppInput): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveApp(await requireActor(), v), "Saved", HERE));
}
export async function deleteAppAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteApp(await requireActor(), { id }), "Removed", HERE));
}
export async function newAppAddressAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.newAppAddress(await requireActor(), { id }), "New address made. The old one no longer works", HERE));
}
export async function testAppAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.testApp(await requireActor(), id);
    return { ok: true, message: `Test sent to ${r.name}`, at: Date.now() };
  });
}

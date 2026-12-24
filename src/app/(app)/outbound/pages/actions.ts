"use server";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const LIST = "/outbound/pages";
const both = (id?: string) => (id ? [LIST, `${LIST}/${id}`] : [LIST]);
export type PageFormInput = Parameters<typeof o.savePage>[1];

export async function savePageAction(v: PageFormInput): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.savePage(await requireActor(), v), "Saved", both(v.id)));
}
export async function setPageLiveAction(id: string, live: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.setPageLive(await requireActor(), { id, live }), live ? "It's live" : "Taken offline", both(id)));
}
export async function copyPageAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.copyPage(await requireActor(), { id }), "Copied. The copy isn't live", both()));
}
export async function deletePageAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deletePage(await requireActor(), { id }), "Deleted", both()));
}
export async function addPageImageAction(dataUrl: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.addPageImage(await requireActor(), { dataUrl }), undefined, []));
}

"use server";
import { revalidatePath } from "next/cache";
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
export async function makeVersionAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.makeVersion(await requireActor(), { id }), "Version B made. Change what you want to try", both(id)));
}
export async function startTestAction(pageId: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.startTest(await requireActor(), { pageId }), "Test started", both(pageId)));
}
export async function endTestAction(pageId: string, keep: "a" | "b", said: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.endTest(await requireActor(), { pageId, keep }), String(said).slice(0, 80), both(pageId)));
}

// ---- Pictures ----

const PICTURES = `${LIST}/pictures`;
export async function addPageImageAction(v: Parameters<typeof o.addPageImage>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.addPageImage(await requireActor(), v), undefined, []));
}
export async function addEmailCopyAction(v: Parameters<typeof o.addEmailCopy>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.addEmailCopy(await requireActor(), v), undefined, []));
}
export async function listPicturesAction(): Promise<ActionState> {
  return safeAction(async () => fromResult({ ok: true, data: await o.listPictures(await requireActor()) }, undefined, []));
}
export async function savePictureAction(v: Parameters<typeof o.savePicture>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.savePicture(await requireActor(), v), "Saved", [PICTURES]));
}
export async function deletePicturesAction(ids: string[]): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.deletePictures(await requireActor(), { ids });
    return fromResult(r, r.ok && r.data.deleted > 1 ? `${r.data.deleted} pictures deleted` : "Deleted", [PICTURES]);
  });
}

// ---- Your own web address ----

export async function saveSiteAction(v: Parameters<typeof o.saveSite>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveSite(await requireActor(), v), "Saved", LIST));
}
export async function removeSiteAction(): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.removeSite(await requireActor(), {}), "Your links use Squall's address again", LIST));
}
export async function checkSiteAction(): Promise<ActionState> {
  return safeAction(async () => {
    const { problem } = await o.checkAddress(await requireActor());
    revalidatePath(LIST);
    // What's wrong shows on the page, where it stays.
    return problem ? { ok: true, at: Date.now() } : { ok: true, at: Date.now(), message: "It works. Your links use it from now on" };
  });
}

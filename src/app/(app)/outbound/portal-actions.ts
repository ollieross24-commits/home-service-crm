"use server";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

/** The private page a client has. Each action is a thin door to a command, which checks who's asking. */
const page = (id: string) => [`/outbound/prospects/${id}`];

export async function shareFileAction(prospectId: string, id: string, shared: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.shareFile(await requireActor(), { id, shared }), shared ? "On their client page now" : "Taken off their client page", page(prospectId)));
}
export async function replacePortalLinkAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.replacePortalLink(await requireActor(), { id }), "The old link stopped. Send them the new one", page(id)));
}
export async function setPortalOpenAction(id: string, open: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.setPortalOpen(await requireActor(), { id, open }), open ? "Their page is on" : "Their page is off", page(id)));
}
export async function confirmContactAction(id: string, what: "email" | "phone", value: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.confirmContact(await requireActor(), { id, what, value }), "Saved", page(id)));
}
export async function askForFilesAction(id: string, what: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.askForFiles(await requireActor(), { prospectId: id, what }), "On their client page now", page(id)));
}
export async function dropFileRequestAction(prospectId: string, id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.dropFileRequest(await requireActor(), { id }), "Taken off their client page", page(prospectId)));
}

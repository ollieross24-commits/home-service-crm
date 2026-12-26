"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ACTIVE_ORG_COOKIE, requireActor } from "@/server/auth/context";
import { approve, ask, conversation, decline, newConversation } from "@/server/domain/ai/assistant";
import { approveMain, askMain, declineMain, deleteMainNote, mainConversation, newMainConversation, ownedBusinesses, saveMainNote } from "@/server/domain/ai/main";
import { safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import type { Who } from "@/lib/ai-chat";

const ok = (data?: unknown, message?: string): ActionState => ({ ok: true, at: Date.now(), data, message });

export async function loadChatAction(who: Who): Promise<ActionState> {
  return safeAction(async () => ok(await (who === "main" ? mainConversation : conversation)(await requireActor())));
}
export async function askAction(who: Who, text: string): Promise<ActionState> {
  return safeAction(async () => ok(await (who === "main" ? askMain : ask)(await requireActor(), String(text))));
}
export async function approveCardAction(who: Who, id: string): Promise<ActionState> {
  return safeAction(async () => ok(await (who === "main" ? approveMain : approve)(await requireActor(), String(id))));
}
export async function declineCardAction(who: Who, id: string): Promise<ActionState> {
  return safeAction(async () => ok(await (who === "main" ? declineMain : decline)(await requireActor(), String(id))));
}
export async function newChatAction(who: Who): Promise<ActionState> {
  return safeAction(async () => ok(await (who === "main" ? newMainConversation : newConversation)(await requireActor())));
}

export async function saveMainNoteAction(body: string): Promise<ActionState> {
  return safeAction(async () => {
    await saveMainNote(await requireActor(), String(body));
    revalidatePath("/settings/main-ai");
    return ok(null, "Saved");
  });
}
export async function deleteMainNoteAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    await deleteMainNote(await requireActor(), String(id));
    revalidatePath("/settings/main-ai");
    return ok(null, "Deleted");
  });
}

/** Opens a page of another of their businesses, such as the job the main AI just booked there. */
export async function openInBusinessAction(orgId: string, href: string): Promise<ActionState> {
  const me = await requireActor();
  const b = (await ownedBusinesses(me)).find((x) => x.id === orgId);
  if (!b) return { ok: false, message: "You don't own that business any more.", at: Date.now() };
  // Only a page of this app, never an address somewhere else.
  const to = /^\/(?!\/)[\w\-/]*$/.test(String(href)) ? String(href) : "/";
  (await cookies()).set(ACTIVE_ORG_COOKIE, b.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect(to);
}

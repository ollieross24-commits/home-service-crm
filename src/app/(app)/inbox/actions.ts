"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { CARD_KINDS, type CardKind } from "@/lib/chat-cards";
import { shareableRecords } from "@/server/domain/inbox/cards";
import { addConversationNote, createChannel, createGroup, deleteChat, deleteConversationNote, deleteTemplate, markConversationRead, openDirect, postChat, saveTemplate, sendSms, updateConversation } from "@/server/domain/inbox";
import { isWebChat, replyToChat } from "@/server/domain/webchat";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import { noteSaved } from "@/lib/mentions";

const STATUS_MSG = { sent: "Sent", queued: "Sending…", not_sent: "Saved, but not sent", failed: "Couldn't send" } as const;

export async function sendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let goTo: string | null = null;
  const st = await safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const actor = await requireActor();
    if (o.conversationId && (await isWebChat(actor, o.conversationId))) {
      const w = await replyToChat(actor, { conversationId: o.conversationId, body: o.body ?? "", alsoText: o.alsoText === "1" });
      if (!w.ok) return fromResult(w);
      revalidatePath(`/inbox/${w.data.conversationId}`);
      const t = w.data.text;
      // The reply is in the chat either way, so the box empties and a text that didn't go is said on its own.
      return { ok: true, message: t ? t.note : "Sent", at: Date.now(), data: { ...w.data, warn: t ? !t.ok : false } };
    }
    const r = await sendSms(actor, { conversationId: o.conversationId || undefined, customerId: o.customerId || undefined, phone: o.phone || undefined, body: o.body ?? "" });
    if (!r.ok) return fromResult(r);
    if (!o.conversationId) goTo = `/inbox/${r.data.conversationId}`;
    revalidatePath(`/inbox/${r.data.conversationId}`);
    const ok = r.data.status === "sent" || r.data.status === "queued";
    return { ok: ok ? true : false, message: ok ? STATUS_MSG[r.data.status] : `${STATUS_MSG[r.data.status]}: ${r.data.error}`, at: Date.now(), data: r.data };
  });
  if (goTo) redirect(goTo);
  return st;
}

export async function addConversationNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const conversationId = String(fd.get("conversationId") ?? "");
    const r = await addConversationNote(await requireActor(), { conversationId, body: String(fd.get("body") ?? "") });
    return fromResult(r, r.ok ? noteSaved(r.data.missed) : undefined, `/inbox/${conversationId}`);
  });
}

export async function deleteConversationNoteAction(id: string) {
  const r = await deleteConversationNote(await requireActor(), { id });
  return fromResult(r, "Note deleted", r.ok ? `/inbox/${r.data.conversationId}` : undefined);
}

export async function markReadAction(id: string) {
  await markConversationRead(await requireActor(), { id });
}

export async function updateConversationAction(input: { id: string; status?: "open" | "closed"; assignedTo?: string | null }) {
  return fromResult(await updateConversation(await requireActor(), input), "Updated", ["/inbox", `/inbox/${input.id}`]);
}

export async function saveTemplateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveTemplate(await requireActor(), formObject(fd) as never), "Saved reply added"));
}

export async function deleteTemplateAction(id: string) {
  return fromResult(await deleteTemplate(await requireActor(), { id }), "Deleted");
}

export async function postChatAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const card = o.cardKind && o.cardId ? { kind: o.cardKind as CardKind, id: o.cardId } : null;
    return fromResult(await postChat(await requireActor(), { channelId: o.channelId, body: o.body ?? "", card }), undefined, "/inbox/team");
  });
}

export async function createGroupAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id: string | null = null;
  const st = await safeAction(async () => {
    const r = await createGroup(await requireActor(), { name: String(fd.get("name") ?? ""), members: fd.getAll("members").map(String) });
    if (r.ok) id = r.data.id;
    return fromResult(r, "Group created");
  });
  if (id) redirect(`/inbox/team?c=${id}`);
  return st;
}

export async function shareableAction(kind: CardKind, q: string) {
  if (!CARD_KINDS.includes(kind)) return [];
  return shareableRecords(await requireActor(), kind, q);
}

export async function deleteChatAction(id: string) {
  return fromResult(await deleteChat(await requireActor(), { id }), "Deleted", "/inbox/team");
}

export async function openDirectAction(userId: string) {
  const r = await openDirect(await requireActor(), { userId });
  if (r.ok) redirect(`/inbox/team?c=${r.data.id}`);
  return fromResult(r);
}

export async function createChannelAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id: string | null = null;
  const st = await safeAction(async () => {
    const r = await createChannel(await requireActor(), { name: String(fd.get("name") ?? "") });
    if (r.ok) id = r.data.id;
    return fromResult(r, "Channel created");
  });
  if (id) redirect(`/inbox/team?c=${id}`);
  return st;
}

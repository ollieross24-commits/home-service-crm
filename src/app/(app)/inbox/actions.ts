"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { createChannel, deleteChat, deleteTemplate, markConversationRead, openDirect, postChat, saveTemplate, sendSms, updateConversation } from "@/server/domain/inbox";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const STATUS_MSG = { sent: "Sent", queued: "Sending…", not_sent: "Saved, but not sent", failed: "Couldn't send" } as const;

export async function sendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let goTo: string | null = null;
  const st = await safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const r = await sendSms(await requireActor(), { conversationId: o.conversationId || undefined, customerId: o.customerId || undefined, phone: o.phone || undefined, body: o.body ?? "" });
    if (!r.ok) return fromResult(r);
    if (!o.conversationId) goTo = `/inbox/${r.data.conversationId}`;
    revalidatePath(`/inbox/${r.data.conversationId}`);
    const ok = r.data.status === "sent" || r.data.status === "queued";
    return { ok: ok ? true : false, message: ok ? STATUS_MSG[r.data.status] : `${STATUS_MSG[r.data.status]}: ${r.data.error}`, at: Date.now(), data: r.data };
  });
  if (goTo) redirect(goTo);
  return st;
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
    return fromResult(await postChat(await requireActor(), { channelId: o.channelId, body: o.body ?? "" }), undefined, "/inbox/team");
  });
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

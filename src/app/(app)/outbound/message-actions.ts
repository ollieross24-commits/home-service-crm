"use server";
import { after } from "next/server";
import { requireActor } from "@/server/auth/context";
import type { Batches } from "@/lib/batches";
import { retryProspectEmail } from "@/server/domain/email-problems";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";

export type MessageForm = { channel: "email" | "sms"; subject: string; body: string; sendAt: string | null; /** Files of the prospect that go along with an email. */ fileIds?: string[] };
const MESSAGES = "/outbound/messages";

export async function sendToProspectAction(prospectId: string, v: MessageForm): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.messageProspect(await requireActor(), { prospectId, ...v });
    revalidatePath(`/outbound/prospects/${prospectId}`);
    const ok = r.status === "sent" || r.status === "scheduled";
    return { ok, message: r.status === "sent" ? "Sent" : r.status === "scheduled" ? "Scheduled" : `It didn't go out. ${r.error ?? ""}`, at: Date.now(), data: { id: r.id } };
  });
}
export async function cancelMessageAction(prospectId: string, id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.cancelMessage(await requireActor(), { id }), "Canceled", [`/outbound/prospects/${prospectId}`]));
}
export async function retryEmailAction(prospectId: string): Promise<ActionState> {
  return safeAction(async () => {
    await retryProspectEmail(await requireActor(), prospectId);
    revalidatePath(`/outbound/prospects/${prospectId}`);
    return { ok: true, message: "Emails can go there again", at: Date.now() };
  });
}
export async function logReplyAction(prospectId: string, body: string, answered: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.logReply(await requireActor(), { prospectId, body, answered }), "Reply added", ["/outbound", `/outbound/prospects/${prospectId}`]));
}
export async function fixEmailsAction(ids: string[]): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.fixEmails.orThrow(await requireActor(), { ids });
    revalidatePath("/outbound/prospects");
    return { ok: true, message: r.fixed === 1 ? "Fixed 1 address" : `Fixed ${r.fixed} addresses`, at: Date.now() };
  });
}
export async function previewBulkAction(target: o.Target, channel: "email" | "sms"): Promise<ActionState> {
  return safeAction(async () => ({ ok: true, at: Date.now(), data: await o.previewBulk(await requireActor(), target, channel) }));
}
export async function sendBulkAction(target: o.Target, v: MessageForm & { name: string; subjectB?: string; batches?: Batches | null }): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.sendBulk(await requireActor(), { target, ...v });
    // The first ones leave right away; the rest follow from the heartbeat.
    if (r.ok && !v.sendAt) after(() => o.processDueMessages().then(() => undefined));
    const st = fromResult(r, undefined, [MESSAGES]);
    if (r.ok) {
      const { count, now, first, skipped } = r.data;
      const what = v.sendAt || first > new Date() ? `Scheduled for ${count}` : now < count ? `Sending to ${now} now and the other ${count - now} in batches` : `Sending to ${count}`;
      st.message = `${what}${skipped ? `, ${skipped} skipped` : ""}`;
    }
    return st;
  });
}
export async function cancelBulkAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.cancelBulk(await requireActor(), { id }), "Stopped", [MESSAGES]));
}
export async function saveLinkAction(v: { id?: string; name: string; url: string; fileId?: string | null; tag: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveLink(await requireActor(), v), "Link saved", [MESSAGES]));
}
export async function deleteLinkAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteLink(await requireActor(), { id }), "Link deleted", [MESSAGES]));
}
export async function saveSavedAction(v: { id?: string; name: string; value: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveSaved(await requireActor(), v), "Detail saved", [MESSAGES]));
}
export async function deleteSavedAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteSaved(await requireActor(), { id }), "Detail deleted", [MESSAGES]));
}

export type EmailDraft = { subject: string; body: string; auto: boolean; look?: "plain" | "logo" };
export async function previewEmailAction(v: EmailDraft): Promise<ActionState> {
  return safeAction(async () => ({ ok: true, at: Date.now(), data: await o.previewEmail(await requireActor(), v) }));
}
export async function testEmailAction(v: EmailDraft): Promise<ActionState> {
  return safeAction(async () => {
    const { to } = await o.sendTestEmail(await requireActor(), v);
    return { ok: true, message: `Test sent to ${to}`, at: Date.now() };
  });
}
export async function setEmailLookAction(look: "plain" | "logo"): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.setEmailLook(await requireActor(), { look }), "Saved", [MESSAGES]));
}

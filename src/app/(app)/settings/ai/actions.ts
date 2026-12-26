"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { tryReply } from "@/server/domain/ai";
import { askMore, deleteNote, keepFacts, readWebsite, saveAnswer, saveNote, skipQuestion } from "@/server/domain/ai/training";
import { planChange, refreshOutlook } from "@/server/domain/ai/outlook";
import { safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const ok = (message?: string, data?: unknown): ActionState => ({ ok: true, at: Date.now(), message, data });
const saved = (message?: string, data?: unknown) => {
  revalidatePath("/settings/ai");
  return ok(message, data);
};

export async function saveAnswerAction(key: string, body: string): Promise<ActionState> {
  return safeAction(async () => {
    await saveAnswer(await requireActor(), { key: String(key), body: String(body) });
    return saved(String(body).trim() ? "Saved" : "Answer deleted");
  });
}
export async function skipQuestionAction(key: string): Promise<ActionState> {
  return safeAction(async () => {
    await skipQuestion(await requireActor(), { key: String(key) });
    return saved();
  });
}
export async function saveNoteAction(body: string, id?: string): Promise<ActionState> {
  return safeAction(async () => {
    await saveNote(await requireActor(), { body: String(body), id: id ? String(id) : undefined });
    return saved("Saved");
  });
}
export async function deleteNoteAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    await deleteNote(await requireActor(), { id: String(id) });
    return saved("Deleted");
  });
}
export async function readWebsiteAction(from: { url?: string; pasted?: string }): Promise<ActionState> {
  return safeAction(async () => ok(undefined, await readWebsite(await requireActor(), { url: from.url ? String(from.url).slice(0, 300) : undefined, pasted: from.pasted ? String(from.pasted) : undefined })));
}
export async function keepFactsAction(input: Parameters<typeof keepFacts>[1]): Promise<ActionState> {
  return safeAction(async () => {
    const r = await keepFacts(await requireActor(), input);
    return saved(r.added ? `${r.added} fact${r.added === 1 ? "" : "s"} saved` : "Nothing new to save");
  });
}
export async function askMoreAction(): Promise<ActionState> {
  return safeAction(async () => {
    const r = await askMore(await requireActor());
    return saved(r.added ? `${r.added} more question${r.added === 1 ? "" : "s"}` : "It has no more questions for now");
  });
}
export async function tryReplyAction(question: string): Promise<ActionState> {
  return safeAction(async () => ok(undefined, await tryReply(await requireActor(), String(question))));
}
export async function refreshOutlookAction(): Promise<ActionState> {
  return safeAction(async () => {
    await refreshOutlook(await requireActor());
    revalidatePath("/dashboard");
    return ok();
  });
}
export async function planChangeAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    await planChange(await requireActor(), String(id));
    revalidatePath("/dashboard");
    return ok("Added to your plan");
  });
}

"use server";
import type { HomeLayout } from "@/lib/outbound-home";
import { callPass } from "@/server/domain/outbound/calling";
import { after } from "next/server";
import { requireActor } from "@/server/auth/context";
import { addProspect, archiveList, clearLooseFiles, createList, deleteProspect, deleteScript, logCall, nothingToAnswer, saveGoals, saveHome, saveScript, setOwner, setOwnProspectsOnly, seedScriptsIfEmpty, setProspectDnc, setProspectStage, updateProspect } from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import type { Outcome, Stage } from "@/lib/outbound";

export type ProspectForm = { company: string; contactName: string; title: string; phone: string; email: string; website: string; city: string; region: string; timezone: string; niche: string; listId: string; notes: string };

export async function addProspectAction(f: ProspectForm): Promise<ActionState> {
  return safeAction(async () => fromResult(await addProspect(await requireActor(), { ...f, source: "Added by hand" }), "Prospect added", ["/outbound", "/outbound/prospects"]));
}

export async function updateProspectAction(id: string, f: ProspectForm): Promise<ActionState> {
  return safeAction(async () => fromResult(await updateProspect(await requireActor(), { id, ...f }), "Saved", ["/outbound/prospects", `/outbound/prospects/${id}`]));
}

export async function deleteProspectAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const res = await deleteProspect(actor, { id });
    if (res.ok) after(() => clearLooseFiles(actor.organizationId));
    return fromResult(res, "Deleted", ["/outbound", "/outbound/prospects", "/outbound/pipeline"]);
  });
}

export async function setStageAction(id: string, stage: Stage, deal?: { setupFee?: string; monthly?: string; lostReason?: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await setProspectStage(await requireActor(), { id, stage, ...deal }), "Moved", ["/outbound", "/outbound/pipeline", `/outbound/prospects/${id}`]));
}

export async function setDncAction(id: string, dnc: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await setProspectDnc(await requireActor(), { id, dnc }), dnc ? "Marked do not call" : "Removed from do not call", ["/outbound", "/outbound/prospects", `/outbound/prospects/${id}`]));
}

export async function logCallAction(prospectId: string, outcome: Outcome, note: string, callbackAt: string | null, deal?: { setupFee?: string; monthly?: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await logCall(await requireActor(), { prospectId, outcome, note, callbackAt, ...deal }), "Logged", ["/outbound", "/outbound/prospects", `/outbound/prospects/${prospectId}`, "/outbound/pipeline", "/dashboard"]));
}

export async function setOwnProspectsOnlyAction(on: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await setOwnProspectsOnly(await requireActor(), { on }), on ? "Callers only see their own prospects now" : "Everybody sees every prospect now", ["/outbound", "/outbound/prospects"]));
}

export async function setOwnerAction(id: string, ownerId: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await setOwner(await requireActor(), { id, ownerId }), ownerId ? "Owner changed" : "No owner now", ["/outbound", "/outbound/prospects", "/outbound/pipeline", `/outbound/prospects/${id}`]));
}

export async function nothingToAnswerAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await nothingToAnswer(await requireActor(), { id }), "Done", ["/outbound", "/outbound/prospects", `/outbound/prospects/${id}`]));
}

export async function saveHomeAction(layout: HomeLayout): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveHome(await requireActor(), layout), "Your home page is saved", ["/outbound"]));
}

export type GoalForm = { userId: string; dials: string; meetings: string; monthly: string };
export async function saveGoalsAction(goals: GoalForm[]): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveGoals(await requireActor(), { goals }), "Goals saved", ["/outbound"]));
}

export async function createListAction(name: string, niche: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await createList(await requireActor(), { name, niche }), "List created", ["/outbound", "/outbound/prospects", "/outbound/dialer"]));
}

export async function archiveListAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await archiveList(await requireActor(), { id }), "List archived", ["/outbound", "/outbound/prospects", "/outbound/dialer"]));
}

export async function saveScriptAction(id: string | null, kind: "opener" | "voicemail" | "objection" | "email" | "text", title: string, body: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveScript(await requireActor(), { id: id ?? undefined, kind, title, body }), "Saved", ["/outbound/scripts", "/outbound/dialer"]));
}

export async function deleteScriptAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await deleteScript(await requireActor(), { id }), "Deleted", ["/outbound/scripts", "/outbound/dialer"]));
}

export async function seedScriptsAction(): Promise<ActionState> {
  return safeAction(async () => fromResult(await seedScriptsIfEmpty(await requireActor(), {}), "Starter scripts added", ["/outbound/scripts", "/outbound/dialer"]));
}

/** A pass for this browser to start calls inside Squall. */
export async function callPassAction(): Promise<ActionState> {
  return safeAction(async () => ({ ok: true, at: Date.now(), data: await callPass(await requireActor()) }));
}

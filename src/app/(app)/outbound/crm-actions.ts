"use server";
import type { TaskEvery } from "@/lib/repeats";
import { noteSaved } from "@/lib/mentions";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import type { ProspectRule } from "@/lib/outbound-filters";

/** Contacts and pipelines. Each action is a thin door to a command, which checks who's asking and what they sent. */

const LISTS = ["/outbound", "/outbound/prospects", "/outbound/pipeline"];
const one = (id: string) => [...LISTS, `/outbound/prospects/${id}`];

export async function saveViewAction(v: { id?: string; name: string; rules: ProspectRule[] }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveView(await requireActor(), v), "Smart list saved", LISTS));
}
export async function deleteViewAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteView(await requireActor(), { id }), "Smart list deleted", LISTS));
}
export async function saveFieldAction(v: { id?: string; label: string; type: "text" | "number" | "date" | "select" | "checkbox"; options: string[] }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveField(await requireActor(), v), "Field saved", LISTS));
}
export async function archiveFieldAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.archiveField(await requireActor(), { id }), "Field removed", LISTS));
}
export async function saveCustomAction(id: string, values: Record<string, string | boolean>): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveCustom(await requireActor(), { id, values }), "Saved", one(id)));
}
export async function setTagsAction(id: string, add: string[], remove: string[]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.setTags(await requireActor(), { id, add, remove }), "Saved", one(id)));
}
export async function setConsentAction(id: string, v: { basis: string; note: string; at: string; dndEmail: boolean; dndSms: boolean }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.setConsent(await requireActor(), { id, ...v, basis: v.basis as "express" | "" }), "Saved", one(id)));
}
export async function bulkAction(target: o.Target, change: o.BulkChange): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const res = await o.bulkUpdate(actor, { target, change });
    const st = fromResult(res, undefined, LISTS);
    if (res.ok && change.do === "delete") after(() => o.clearLooseFiles(actor.organizationId));
    if (res.ok) st.message = change.do === "delete" ? `${res.data.changed} deleted` : `${res.data.changed} changed${res.data.matched > res.data.changed ? `, ${res.data.matched - res.data.changed} already were` : ""}`;
    return st;
  });
}
export async function startImportAction(v: Parameters<typeof o.startImport>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.startImport(await requireActor(), v)));
}
export async function importRowsAction(id: string, from: number, rows: string[][]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.importRows(await requireActor(), { id, from, rows })));
}
export async function undoImportAction(id: string, after: string | null): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.undoImport(await requireActor(), { id, after }), undefined, ["/outbound", "/outbound/prospects", "/outbound/prospects/import"]));
}
type PersonForm = { id?: string; prospectId: string; name: string; title: string; phone: string; email: string; dnc: boolean };
export async function savePersonAction(v: PersonForm): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.savePerson(await requireActor(), v), v.id ? "Saved" : `${v.name.trim()} added`, one(v.prospectId)));
}
export async function deletePersonAction(prospectId: string, id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deletePerson(await requireActor(), { id }), "Removed", one(prospectId)));
}
/** Saves what's in the form first, so nothing typed there is lost. */
export async function makeMainAction(v: PersonForm & { id: string }): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const saved = await o.savePerson(actor, v);
    return fromResult(saved.ok ? await o.makeMain(actor, { id: v.id }) : saved, `${v.name.trim()} is the main contact now`, one(v.prospectId));
  });
}
export async function deleteProspectFileAction(prospectId: string, id: string): Promise<ActionState> {
  return safeAction(async () => {
    await o.deleteProspectFile(await requireActor(), id);
    revalidatePath(`/outbound/prospects/${prospectId}`);
    return { ok: true, message: "File deleted", at: Date.now() };
  });
}
export async function addNoteAction(prospectId: string, body: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.addNote(await requireActor(), { prospectId, body });
    return fromResult(r, r.ok ? noteSaved(r.data.missed) : undefined, one(prospectId));
  });
}
export async function changeNoteAction(prospectId: string, v: { id: string; pinned?: boolean; remove?: boolean }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.changeNote(await requireActor(), v), v.remove ? "Note deleted" : v.pinned ? "Pinned" : "Unpinned", one(prospectId)));
}
export async function addTaskAction(prospectId: string, v: { title: string; dueAt: string | null; assigneeId: string; repeat?: TaskEvery | null }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.addProspectTask(await requireActor(), { prospectId, ...v }), "To-do added", [...one(prospectId), "/dashboard"]));
}
export async function finishTaskAction(prospectId: string, id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.finishProspectTask(await requireActor(), { id, done: true }), "Done", [...one(prospectId), "/outbound", "/dashboard"]));
}
export async function stopTaskAction(prospectId: string, id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.stopProspectTask(await requireActor(), { id }), "It won't come back after this one", [...one(prospectId), "/outbound", "/dashboard"]));
}
export async function mergeAction(keepId: string, dropId: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.mergeProspects(await requireActor(), { keepId, dropId }), "Merged", [...one(keepId), "/outbound/prospects/duplicates"]));
}
export type DealForm = { name: string; setupFee: string; monthly: string; expectedClose: string; ownerId: string };
export async function createDealAction(prospectId: string, v: DealForm & { pipelineId: string; stageId: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.createDeal(await requireActor(), { prospectId, ...v, setupFee: v.setupFee || "0", monthly: v.monthly || "0" }), "Deal added", one(prospectId)));
}
export async function updateDealAction(prospectId: string, id: string, v: DealForm): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.updateDeal(await requireActor(), { id, ...v, setupFee: v.setupFee || "0", monthly: v.monthly || "0" }), "Deal saved", one(prospectId)));
}
export async function moveDealAction(prospectId: string, v: { id: string; stageId?: string; status?: "open" | "won" | "lost"; lostReason?: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.moveDeal(await requireActor(), v), "Moved", one(prospectId)));
}
export async function deleteDealAction(prospectId: string, id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteDeal(await requireActor(), { id }), "Deal deleted", one(prospectId)));
}
export async function savePipelineAction(v: { id?: string; name: string; stages: { id?: string; name: string; color: string; probability: number; role: "contacted" | "meeting" | "proposal" }[] }): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.savePipeline(await requireActor(), v), "Pipeline saved", LISTS));
}
export async function archivePipelineAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.archivePipeline(await requireActor(), { id }), "Pipeline removed", LISTS));
}
export async function checkSiteAction(prospectId: string, url: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.checkSite(await requireActor(), { prospectId, url });
    // When it can't be opened, the card says why.
    return { ok: true, message: r.problem ? undefined : "Website checked", at: Date.now() };
  });
}

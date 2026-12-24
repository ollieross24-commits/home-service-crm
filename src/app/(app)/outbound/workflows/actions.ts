"use server";
import { after } from "next/server";
import { requireActor } from "@/server/auth/context";
import type { Batches } from "@/lib/batches";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const LIST = "/outbound/workflows";
const both = (id?: string) => (id ? [LIST, `${LIST}/${id}`] : [LIST]);
export type WorkflowForm = Parameters<typeof o.saveWorkflow>[1];

export async function saveWorkflowAction(v: WorkflowForm): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveWorkflow(await requireActor(), v), "Workflow saved", both(v.id)));
}
export async function switchWorkflowAction(id: string, on: boolean): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.switchWorkflow(await requireActor(), { id, on });
    const st = fromResult(r, undefined, both(id));
    if (r.ok) st.message = on ? "Workflow on" : r.data.stopped ? `Workflow off. ${r.data.stopped} taken out of it` : "Workflow off";
    return st;
  });
}
export async function copyWorkflowAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.copyWorkflow(await requireActor(), { id }), "Copied. The copy is off", both()));
}
export async function deleteWorkflowAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteWorkflow(await requireActor(), { id }), "Workflow deleted", both()));
}
export async function stopRunAction(id: string, workflowId: string, prospectId: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.stopWorkflowRun(await requireActor(), { id }), "Taken out of the workflow", [...both(workflowId), `/outbound/prospects/${prospectId}`]));
}
export async function addToWorkflowAction(workflowId: string, target: o.Target, batches?: Batches | null): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.addToWorkflow(await requireActor(), { workflowId, target, batches });
    const st = fromResult(r, undefined, [...both(workflowId), "/outbound/prospects", ...(target.ids?.length === 1 ? [`/outbound/prospects/${target.ids[0]}`] : [])]);
    // Get going now instead of at the next minute.
    if (r.ok && r.data.added) after(async () => void (await (await import("@/server/events/heartbeat")).runTimed()));
    if (r.ok) st.message = `${r.data.added} added${r.data.first > new Date() ? ", and they start in batches later" : r.data.now < r.data.added ? `, and ${r.data.now} of them start now` : ""}${r.data.skipped ? `, ${r.data.skipped} skipped because they've been through it, are in it now, or are marked do not call` : ""}`;
    return st;
  });
}

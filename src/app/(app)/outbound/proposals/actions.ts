"use server";
import { requireActor } from "@/server/auth/context";
import * as o from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

const LIST = "/outbound/proposals";
const both = (id?: string) => (id ? [LIST, `${LIST}/${id}`] : [LIST]);

export async function saveProposalAction(v: Parameters<typeof o.saveProposal>[1]): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.saveProposal(await requireActor(), v), "Saved", both(v.id)));
}
export async function sendProposalAction(id: string, message: { channel: "email" | "sms"; subject: string; body: string } | null): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.sendProposal(await requireActor(), { id, message });
    const ok = r.status === "sent" || r.status === "shared";
    return fromResult({ ok: true, data: { ...r, ok } }, r.status === "sent" ? "Proposal sent" : undefined, both(id));
  });
}
export async function withdrawProposalAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.withdrawProposal(await requireActor(), { id }), "Taken back. The link no longer shows it", both(id)));
}
export async function copyProposalAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.copyProposal(await requireActor(), { id }), "Copied", both()));
}
export async function deleteProposalAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteProposal(await requireActor(), { id }), "Deleted", both()));
}
export async function invoiceProposalAction(id: string, firstMonth: boolean): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.invoiceProposal(await requireActor(), { id, firstMonth }), "Draft invoice made", both(id)));
}
export async function saveProposalTemplateAction(v: Parameters<typeof o.saveProposalTemplate>[1]): Promise<ActionState> {
  return safeAction(async () => {
    const r = await o.saveProposalTemplate(await requireActor(), v);
    return fromResult(r, r.ok && r.data.replaced ? "Template updated" : "Template saved", both());
  });
}
export async function deleteProposalTemplateAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await o.deleteProposalTemplate(await requireActor(), { id }), "Template deleted", both()));
}

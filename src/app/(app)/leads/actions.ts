"use server";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { convertLead, createLead, deleteLead, importLeadsCsv, markLeadContacted, moveLeadStage, updateLead } from "@/server/domain/leads";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

function payload(o: Record<string, unknown>) {
  const services = ([] as unknown[]).concat(o.servicesInterested ?? []).map(String);
  return {
    firstName: o.firstName as string,
    lastName: o.lastName as string,
    companyName: o.companyName as string,
    email: o.email as string,
    phone: o.phone as string,
    addressLine1: o.addressLine1 as string,
    city: o.city as string,
    province: o.province as string,
    postalCode: o.postalCode as string,
    // The map pin from the address box; blank means none (not 0,0).
    lat: o.lat && o.lng && Number.isFinite(Number(o.lat)) ? Number(o.lat) : null,
    lng: o.lat && o.lng && Number.isFinite(Number(o.lng)) ? Number(o.lng) : null,
    sourceId: o.sourceId as string,
    ownerId: o.ownerId as string,
    estimatedValue: (o.estimatedValue as string) || null,
    servicesInterested: services,
    message: o.message as string,
  };
}

export async function createLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    const res = await createLead(await requireActor(), { ...payload(o), stageId: (o.stageId as string) || null, allowDuplicate: o.allowDuplicate === "true" });
    if (!res.ok) return { ...fromResult(res), data: { duplicate: res.error.code === "CONFLICT" } };
    return fromResult(res, "Lead added", "/leads");
  });
}

export async function updateLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    return fromResult(await updateLead(await requireActor(), { id: String(o.id), ...payload(o) }), "Lead saved", `/leads/${o.id}`);
  });
}

export async function moveStageAction(id: string, stageId: string, lostReason?: string) {
  return fromResult(await moveLeadStage(await requireActor(), { id, stageId, lostReason }), "Moved", "/leads");
}

export async function contactedAction(id: string) {
  return fromResult(await markLeadContacted(await requireActor(), { id }), "Marked as contacted", `/leads/${id}`);
}

export async function convertLeadAction(id: string) {
  const res = await convertLead(await requireActor(), { id });
  if (res.ok) redirect(`/customers/${res.data.customerId}`);
  return fromResult(res);
}

export async function deleteLeadAction(id: string) {
  const res = await deleteLead(await requireActor(), { id });
  if (res.ok) redirect("/leads");
  return fromResult(res);
}

export async function importLeadsAction(csv: string, allowDuplicates: boolean) {
  const res = await importLeadsCsv(await requireActor(), { csv, allowDuplicates });
  return res.ok ? { ok: true as const, data: res.data } : { ok: false as const, message: res.error.message };
}

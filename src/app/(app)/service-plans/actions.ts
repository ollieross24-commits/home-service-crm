"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { activatePlanOffline, cancelPlan, createPlan, emailPlanForSignature, preparePlanForSignature, skipVisit, updatePlan } from "@/server/domain/plans";
import { fromResult } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export type PlanPayload = {
  id?: string;
  customerId: string;
  addressId: string | null;
  name: string;
  frequency: string;
  customEvery: number | null;
  customUnit: string | null;
  startDate: string;
  termMonths: number;
  items: unknown[];
  discountPercent: number;
  billing: "per_visit" | "upfront";
  autoRenew: boolean;
  renewalNoticeDays: number;
  notes: string;
};

export async function savePlanAction(p: PlanPayload): Promise<ActionState> {
  const actor = await requireActor();
  const res = p.id ? await updatePlan(actor, { ...(p as object), id: p.id } as never) : await createPlan(actor, p as never);
  if (!res.ok) return fromResult(res);
  const id = p.id ?? (res.data as { id: string }).id;
  revalidatePath(`/service-plans/${id}`);
  redirect(`/service-plans/${id}`);
}

export async function sendPlanAction(id: string) {
  const r = await emailPlanForSignature(await requireActor(), id);
  revalidatePath(`/service-plans/${id}`);
  return { ok: r.ok, message: r.message, url: r.url };
}

export async function prepareLinkAction(id: string) {
  const r = await preparePlanForSignature(await requireActor(), { id, templateId: null });
  revalidatePath(`/service-plans/${id}`);
  return r.ok ? { ok: true as const, url: r.data.url } : { ok: false as const, message: r.error.message };
}

export async function offlineAction(id: string) {
  return fromResult(await activatePlanOffline(await requireActor(), { id, confirm: true }), "Plan activated", `/service-plans/${id}`);
}

export async function cancelPlanAction(id: string, reason: string) {
  const res = await cancelPlan(await requireActor(), { id, reason });
  return fromResult(res, res.ok ? `Plan cancelled${res.data.cancelledJobs ? ` and ${res.data.cancelledJobs} upcoming job(s) cancelled` : ""}` : undefined, `/service-plans/${id}`);
}

export async function skipVisitAction(planId: string, visitId: string) {
  return fromResult(await skipVisit(await requireActor(), { visitId }), "Visit skipped", `/service-plans/${planId}`);
}

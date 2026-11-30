"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import {
  acceptEstimateByStaff,
  createEstimate,
  deleteEstimate,
  duplicateEstimate,
  markEstimateSent,
  sendEstimateEmail,
  updateEstimate,
} from "@/server/domain/estimates";
import { fromResult } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export type EstimatePayload = {
  id?: string;
  customerId: string | null;
  leadId: string | null;
  addressId: string | null;
  title: string;
  message: string;
  terms: string;
  validUntil: string;
  items: unknown[];
  discount: { type: "none" | "amount" | "percent"; value: number };
  allowSelfBooking: boolean;
  minNoticeHours: number | null;
};

export async function saveEstimateAction(p: EstimatePayload): Promise<ActionState> {
  const actor = await requireActor();
  const base = { ...p, items: p.items as never };
  if (p.id) {
    const res = await updateEstimate(actor, { ...base, id: p.id });
    if (!res.ok) return fromResult(res);
    revalidatePath(`/estimates/${p.id}`);
    redirect(`/estimates/${p.id}`);
  }
  const res = await createEstimate(actor, base);
  if (!res.ok) return fromResult(res);
  redirect(`/estimates/${res.data.id}`);
}

export async function sendEstimateAction(id: string, to?: string) {
  const res = await sendEstimateEmail(await requireActor(), id, { to });
  revalidatePath(`/estimates/${id}`);
  return res.ok ? { ok: true as const, message: "Estimate emailed" } : { ok: false as const, message: res.error.message };
}

export async function markSentAction(id: string) {
  return fromResult(await markEstimateSent(await requireActor(), { id, channel: "manual" }), "Marked as sent", `/estimates/${id}`);
}

export async function acceptByStaffAction(id: string, selectedOptionalIds: string[]) {
  const res = await acceptEstimateByStaff(await requireActor(), { id, selectedOptionalIds });
  if (res.ok && res.data.jobId) redirect(`/jobs/${res.data.jobId}?fromEstimate=1`);
  return fromResult(res, "Accepted", `/estimates/${id}`);
}

export async function duplicateEstimateAction(id: string) {
  const res = await duplicateEstimate(await requireActor(), { id });
  if (res.ok) redirect(`/estimates/${res.data.id}/edit`);
  return fromResult(res);
}

export async function deleteEstimateAction(id: string) {
  const res = await deleteEstimate(await requireActor(), { id });
  if (res.ok) redirect("/estimates");
  return fromResult(res);
}

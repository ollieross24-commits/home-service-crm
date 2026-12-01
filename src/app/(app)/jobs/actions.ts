"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { addChecklistItem, createJob, deleteJob, scheduleJob, toggleChecklistItem, transitionJobStatus, unscheduleJob, updateJobDetails } from "@/server/domain/jobs";
import { fromResult } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export type JobPayload = {
  customerId: string;
  addressId: string | null;
  title: string;
  items: unknown[];
  discount: { type: "none" | "amount" | "percent"; value: number };
  instructions: string;
  internalNotes: string;
  salespersonId: string | null;
  indicators: string[];
  startsAt: string | null;
  durationMinutes: number | null;
  assigneeIds: string[];
  crewId: string | null;
  override: boolean;
};

export async function createJobAction(p: JobPayload): Promise<ActionState> {
  const res = await createJob(await requireActor(), { ...p, items: p.items as never });
  if (!res.ok) return fromResult(res);
  redirect(`/jobs/${res.data.id}`);
}

export async function updateJobAction(id: string, p: Omit<JobPayload, "customerId" | "startsAt" | "durationMinutes" | "assigneeIds" | "crewId" | "override">): Promise<ActionState> {
  return fromResult(await updateJobDetails(await requireActor(), { id, ...p, items: p.items as never }), "Job updated", `/jobs/${id}`);
}

export async function scheduleJobAction(p: { id: string; startsAt: string; durationMinutes: number; assigneeIds: string[]; crewId: string | null; override: boolean }): Promise<ActionState> {
  const res = await scheduleJob(await requireActor(), { ...p, crewId: p.crewId ?? "" });
  revalidatePath("/calendar");
  return fromResult(res, "Scheduled", `/jobs/${p.id}`);
}

export async function unscheduleJobAction(id: string) {
  return fromResult(await unscheduleJob(await requireActor(), { id }), "Moved to unscheduled", `/jobs/${id}`);
}

export async function transitionAction(id: string, to: "en_route" | "started" | "completed" | "cancelled" | "scheduled", note?: string, loc?: { lat: number; lng: number } | null) {
  const res = await transitionJobStatus(await requireActor(), { id, to, note, lat: loc?.lat, lng: loc?.lng });
  revalidatePath("/field");
  return fromResult(res, { en_route: "On the way", started: "Job started", completed: "Job completed", cancelled: "Job cancelled", scheduled: "Back to scheduled" }[to], `/jobs/${id}`);
}

export async function toggleChecklistAction(jobId: string, itemId: string, done: boolean) {
  const res = await toggleChecklistItem(await requireActor(), { itemId, done });
  revalidatePath(`/jobs/${jobId}`);
  return fromResult(res);
}

export async function addChecklistAction(jobId: string, label: string) {
  return fromResult(await addChecklistItem(await requireActor(), { jobId, label }), "Added", `/jobs/${jobId}`);
}

export async function deleteJobAction(id: string) {
  const res = await deleteJob(await requireActor(), { id });
  if (res.ok) redirect("/jobs");
  return fromResult(res);
}

export async function deletePhotoAction(jobId: string, fileId: string) {
  const { deleteFile } = await import("@/server/domain/files");
  return fromResult(await deleteFile(await requireActor(), { id: fileId }), "Deleted", `/jobs/${jobId}`);
}

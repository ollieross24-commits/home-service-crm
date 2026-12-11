"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import {
  addChecklistItem,
  confirmBookingRequest,
  createJob,
  declineBookingRequest,
  deleteJob,
  scheduleJob,
  toggleChecklistItem,
  transitionJobStatus,
  unscheduleJob,
  updateJobDetails,
} from "@/server/domain/jobs";
import { fromResult } from "@/server/actions/run";
import { createExpense } from "@/server/domain/expenses";
import { can } from "@/server/domain/_core/actor";
import { formatInTz } from "@/lib/dates";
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
  /** Costs logged against the new job (pre-tax dollars). */
  expenses?: { vendor: string; categoryId: string; amount: string }[];
};

export async function createJobAction({
  expenses: costs = [],
  ...p
}: JobPayload): Promise<ActionState> {
  const actor = await requireActor();
  const res = await createJob(actor, { ...p, items: p.items as never });
  if (!res.ok) return fromResult(res);
  if (costs.length && can(actor, "expenses.create")) {
    const today = formatInTz(new Date(), actor.timezone, "yyyy-MM-dd");
    for (const c of costs) {
      // The job exists either way; a cost that fails to save can be added again on the job page.
      await createExpense(actor, {
        vendor: c.vendor,
        categoryId: c.categoryId,
        amount: c.amount,
        incurredOn: today,
        jobId: res.data.id,
        receiptFileId: null,
      });
    }
  }
  redirect(`/jobs/${res.data.id}`);
}

export async function updateJobAction(
  id: string,
  p: Omit<
    JobPayload,
    | "customerId"
    | "startsAt"
    | "durationMinutes"
    | "assigneeIds"
    | "crewId"
    | "override"
  >,
): Promise<ActionState> {
  return fromResult(
    await updateJobDetails(await requireActor(), {
      id,
      ...p,
      items: p.items as never,
    }),
    "Job updated",
    `/jobs/${id}`,
  );
}

export async function scheduleJobAction(p: {
  id: string;
  startsAt: string;
  durationMinutes: number;
  assigneeIds: string[];
  crewId: string | null;
  override: boolean;
}): Promise<ActionState> {
  const res = await scheduleJob(await requireActor(), {
    ...p,
    crewId: p.crewId ?? "",
  });
  revalidatePath("/calendar");
  return fromResult(res, "Scheduled", `/jobs/${p.id}`);
}

/** Says yes to a time a customer asked for online: at that time, or at the one passed. Nothing is sent to the customer. */
export async function confirmBookingRequestAction(p: { id: string; startsAt?: string; override?: boolean }): Promise<ActionState> {
  // No revalidation on purpose. A server action that revalidates re-renders the page it was called from, and the page
  // would drop the "text them the answer" card the moment the request is answered. Pages aren't cached between visits,
  // and "Done" on that card refreshes the one that's open.
  return fromResult(await confirmBookingRequest(await requireActor(), p), "Booked");
}

export async function declineBookingRequestAction(id: string): Promise<ActionState> {
  return fromResult(await declineBookingRequest(await requireActor(), { id }), "Request declined");
}

export async function unscheduleJobAction(id: string) {
  return fromResult(
    await unscheduleJob(await requireActor(), { id }),
    "Moved to unscheduled",
    `/jobs/${id}`,
  );
}

export async function transitionAction(
  id: string,
  to: "en_route" | "started" | "completed" | "cancelled" | "scheduled",
  note?: string,
  loc?: { lat: number; lng: number } | null,
) {
  const res = await transitionJobStatus(await requireActor(), {
    id,
    to,
    note,
    lat: loc?.lat,
    lng: loc?.lng,
  });
  revalidatePath("/field");
  return fromResult(
    res,
    {
      en_route: "On the way",
      started: "Job started",
      completed: "Job completed",
      cancelled: "Job cancelled",
      scheduled: "Back to scheduled",
    }[to],
    `/jobs/${id}`,
  );
}

export async function toggleChecklistAction(
  jobId: string,
  itemId: string,
  done: boolean,
) {
  const res = await toggleChecklistItem(await requireActor(), { itemId, done });
  revalidatePath(`/jobs/${jobId}`);
  return fromResult(res);
}

export async function addChecklistAction(jobId: string, label: string) {
  return fromResult(
    await addChecklistItem(await requireActor(), { jobId, label }),
    "Added",
    `/jobs/${jobId}`,
  );
}

export async function deleteJobAction(id: string) {
  const res = await deleteJob(await requireActor(), { id });
  if (res.ok) redirect("/jobs");
  return fromResult(res);
}

export async function deletePhotoAction(jobId: string, fileId: string) {
  const { deleteFile } = await import("@/server/domain/files");
  return fromResult(
    await deleteFile(await requireActor(), { id: fileId }),
    "Deleted",
    `/jobs/${jobId}`,
  );
}

"use server";
import { requireActor } from "@/server/auth/context";
import { customerAddresses, customerOptions, findDuplicates } from "@/server/domain/customers";
import { addNote, deleteNote, toggleNotePin, createTask, setTaskDone, deleteTask } from "@/server/domain/notes";
import { fromResult } from "@/server/actions/run";
import { revalidatePath } from "next/cache";

export async function searchCustomersAction(q: string) {
  const actor = await requireActor();
  return customerOptions(actor, q);
}

export async function customerAddressesAction(customerId: string) {
  const actor = await requireActor();
  const rows = await customerAddresses(actor, customerId);
  return rows.map((a) => ({ id: a.id, label: [a.line1, a.city].filter(Boolean).join(", "), isPrimary: a.isPrimary }));
}

export async function duplicatesAction(p: { email?: string; phone?: string; excludeCustomerId?: string }) {
  const actor = await requireActor();
  return findDuplicates(actor, p);
}

export async function addNoteAction(entityType: "customer" | "lead" | "job" | "estimate", entityId: string, body: string, path: string) {
  const actor = await requireActor();
  return fromResult(await addNote(actor, { entityType, entityId, body }), "Note added", path);
}

export async function deleteNoteAction(id: string, path: string) {
  return fromResult(await deleteNote(await requireActor(), { id }), "Note deleted", path);
}

export async function pinNoteAction(id: string, pinned: boolean, path: string) {
  return fromResult(await toggleNotePin(await requireActor(), { id, pinned }), pinned ? "Pinned" : "Unpinned", path);
}

export async function createTaskAction(p: { title: string; dueAt?: string | null; assigneeId?: string | null; entityType?: "customer" | "lead" | "job" | "estimate" | null; entityId?: string | null }, path: string) {
  return fromResult(await createTask(await requireActor(), p), "Task added", path);
}

export async function setTaskDoneAction(id: string, done: boolean, path: string) {
  const res = await setTaskDone(await requireActor(), { id, done });
  revalidatePath(path);
  return fromResult(res);
}

export async function deleteTaskAction(id: string, path: string) {
  return fromResult(await deleteTask(await requireActor(), { id }), "Task deleted", path);
}

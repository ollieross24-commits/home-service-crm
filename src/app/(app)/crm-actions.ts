"use server";
import type { TaskEvery } from "@/lib/repeats";
import { requireActor } from "@/server/auth/context";
import { addAddress, createCustomer, customerAddresses, customerOptions, findDuplicates } from "@/server/domain/customers";
import { addNote, deleteNote, toggleNotePin, createTask, setTaskDone, stopRepeating, deleteTask } from "@/server/domain/notes";
import { fromResult } from "@/server/actions/run";
import { revalidatePath } from "next/cache";
import { noteSaved } from "@/lib/mentions";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { PROVINCE_CENTRES, placeAt, searchPlaces } from "@/server/integrations/geocoding";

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
  const r = await addNote(actor, { entityType, entityId, body });
  return fromResult(r, r.ok ? noteSaved(r.data.missed) : undefined, path);
}

export async function deleteNoteAction(id: string, path: string) {
  return fromResult(await deleteNote(await requireActor(), { id }), "Note deleted", path);
}

export async function pinNoteAction(id: string, pinned: boolean, path: string) {
  return fromResult(await toggleNotePin(await requireActor(), { id, pinned }), pinned ? "Pinned" : "Unpinned", path);
}

export async function createTaskAction(p: { title: string; dueAt?: string | null; assigneeId?: string | null; entityType?: "customer" | "lead" | "job" | "estimate" | null; entityId?: string | null; repeat?: TaskEvery | null }, path: string) {
  return fromResult(await createTask(await requireActor(), p), "Task added", path);
}

export async function setTaskDoneAction(id: string, done: boolean, path: string) {
  const res = await setTaskDone(await requireActor(), { id, done });
  revalidatePath(path);
  return fromResult(res);
}

export async function stopRepeatingAction(id: string, path: string) {
  return fromResult(await stopRepeating(await requireActor(), { id }), "It won't come back after this one", path);
}

export async function deleteTaskAction(id: string, path: string) {
  return fromResult(await deleteTask(await requireActor(), { id }), "Task deleted", path);
}

// ---------- Address lookup (search as you type, and tap-on-map) ----------

async function homeArea(organizationId: string) {
  const [o] = await systemDb().select({ province: organizations.province }).from(organizations).where(eq(organizations.id, organizationId));
  return PROVINCE_CENTRES[o?.province ?? "PE"] ?? PROVINCE_CENTRES.PE;
}

/** Address suggestions, nearest to the business first. */
export async function searchPlacesAction(q: string, near?: { lat: number; lng: number } | null) {
  const actor = await requireActor();
  if (typeof q !== "string" || q.trim().length < 3) return [];
  return searchPlaces(q.slice(0, 200), near ?? (await homeArea(actor.organizationId)));
}

/** The street address at a point on the map (for pins dropped by tapping). */
export async function placeAtAction(lat: number, lng: number) {
  await requireActor();
  return placeAt(Number(lat), Number(lng));
}

/** Where a map should open when there's nothing else to centre on. */
export async function homeAreaAction() {
  const actor = await requireActor();
  return homeArea(actor.organizationId);
}

// ---------- Quick create from the new job screen ----------

type QuickAddress = { line1: string; line2?: string; city?: string; province?: string; postalCode?: string; lat?: number | null; lng?: number | null };

const cleanAddress = (a: QuickAddress | null | undefined) =>
  a && a.line1?.trim()
    ? { line1: a.line1, line2: a.line2 ?? "", city: a.city ?? "", province: a.province ?? "PE", postalCode: a.postalCode ?? "", lat: a.lat ?? null, lng: a.lng ?? null }
    : null;

/** Name, phone and address are enough to book a job; everything else can be filled in later from the customer page. */
export async function quickCreateCustomerAction(p: { name: string; phone?: string; email?: string; address?: QuickAddress | null; allowDuplicate?: boolean }) {
  const actor = await requireActor();
  const [firstName, ...rest] = String(p.name ?? "").trim().split(/\s+/);
  const res = await createCustomer(actor, {
    type: "residential",
    firstName: firstName ?? "",
    lastName: rest.join(" "),
    phone: p.phone ?? "",
    email: p.email ?? "",
    address: cleanAddress(p.address) as never,
    allowDuplicate: p.allowDuplicate === true,
  } as never);
  if (!res.ok) return { ok: false as const, message: res.error.message, duplicate: res.error.code === "CONFLICT", fieldErrors: res.error.fieldErrors };
  revalidatePath("/customers");
  const addr = cleanAddress(p.address);
  return {
    ok: true as const,
    customer: { id: res.data.id, name: res.data.displayName, email: p.email || null, phone: p.phone || null, address: addr ? [addr.line1, addr.city].filter(Boolean).join(", ") : null },
    addressId: res.data.addressId as string | null,
  };
}

/** Adds an address to a customer who has none yet, straight from the new job screen. */
export async function addCustomerAddressAction(customerId: string, a: QuickAddress) {
  const addr = cleanAddress(a);
  if (!addr) return { ok: false as const, message: "Enter the street address" };
  const res = await addAddress(await requireActor(), { ...addr, customerId } as never);
  if (!res.ok) return { ok: false as const, message: res.error.message };
  return { ok: true as const, id: res.data.id };
}

"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { addAddress, createCustomer, deleteCustomer, mergeCustomers, removeAddress, setCustomerArchived, updateAddress, updateCustomer } from "@/server/domain/customers";
import { retryCustomerEmail } from "@/server/domain/email-problems";
import { customerHubLink } from "@/server/domain/customers/hub";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

function customerPayload(o: Record<string, unknown>) {
  const custom: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (k.startsWith("cf_")) custom[k.slice(3)] = v;
  return {
    type: o.type as "residential" | "commercial",
    firstName: o.firstName as string,
    lastName: o.lastName as string,
    companyName: o.companyName as string,
    email: o.email as string,
    phone: o.phone as string,
    altPhone: o.altPhone as string,
    tags: (o.tags as string) ?? "",
    leadSourceId: o.leadSourceId as string,
    smsOptIn: o.smsOptIn === true,
    emailOptIn: o.emailOptIn === true,
    marketingConsent: o.marketingConsent === true,
    customFields: custom,
  };
}

/** The map pin from the address box, if one was chosen. Blank hidden inputs mean "no pin", not 0,0. */
function pinFrom(o: Record<string, unknown>) {
  const lat = Number(o.lat), lng = Number(o.lng);
  return o.lat && o.lng && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {};
}

export async function createCustomerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    const address = o.line1 ? { line1: o.line1, line2: o.line2, city: o.city, province: o.province, postalCode: o.postalCode, accessNotes: o.accessNotes, ...pinFrom(o) } : null;
    const res = await createCustomer(await requireActor(), { ...customerPayload(o), address: address as never, allowDuplicate: o.allowDuplicate === "true" });
    if (!res.ok) return { ...fromResult(res), data: { duplicate: res.error.code === "CONFLICT" } };
    redirect(`/customers/${res.data.id}`);
  });
}

export async function updateCustomerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    const id = String(o.id);
    return fromResult(await updateCustomer(await requireActor(), { id, ...customerPayload(o) }), "Customer saved", `/customers/${id}`);
  });
}

export async function saveAddressAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const actor = await requireActor();
    const base = { label: o.label, line1: o.line1, line2: o.line2, city: o.city, province: o.province, postalCode: o.postalCode, accessNotes: o.accessNotes, isPrimary: o.isPrimary === true, ...pinFrom(o) } as never;
    const res = o.id ? await updateAddress(actor, { ...(base as object), id: String(o.id) } as never) : await addAddress(actor, { ...(base as object), customerId: String(o.customerId) } as never);
    return fromResult(res, "Address saved", `/customers/${o.customerId}`);
  });
}

export async function retryCustomerEmailAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    await retryCustomerEmail(await requireActor(), id);
    revalidatePath(`/customers/${id}`);
    return { ok: true, message: "Emails can go there again", at: Date.now() };
  });
}

export async function removeAddressAction(id: string, customerId: string) {
  return fromResult(await removeAddress(await requireActor(), { id }), "Address removed", `/customers/${customerId}`);
}

export async function archiveCustomerAction(id: string, archived: boolean) {
  return fromResult(await setCustomerArchived(await requireActor(), { id, archived }), archived ? "Customer archived" : "Customer restored", `/customers/${id}`);
}

export async function deleteCustomerAction(id: string) {
  const res = await deleteCustomer(await requireActor(), { id });
  if (res.ok) redirect("/customers?deleted=1");
  return fromResult(res);
}

export async function mergeCustomerAction(sourceId: string, targetId: string) {
  const res = await mergeCustomers(await requireActor(), { sourceId, targetId });
  if (res.ok) redirect(`/customers/${targetId}?merged=1`);
  return fromResult(res);
}

export async function customerHubLinkAction(customerId: string, reset = false) {
  const r = await customerHubLink(await requireActor(), { customerId, reset });
  return r.ok ? { ok: true as const, url: r.data.url } : { ok: false as const, message: r.error.message };
}

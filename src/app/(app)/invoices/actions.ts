"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { createInvoice, createInvoiceFromJob, invoiceJobsInBatch, issueInvoice, markInvoiceSent, sendInvoiceEmail, setInvoiceBeforeAfter, voidInvoice } from "@/server/domain/invoices";
import { recordPayment, refundPayment } from "@/server/domain/payments";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function invoiceFromJobAction(jobId: string) {
  const res = await createInvoiceFromJob(await requireActor(), { jobId });
  if (res.ok) redirect(`/invoices/${res.data.id}`);
  return fromResult(res);
}

export async function createInvoiceAction(p: { customerId: string; items: unknown[]; discount: { type: "none" | "amount" | "percent"; value: number }; notes: string; dueDate: string }): Promise<ActionState> {
  const res = await createInvoice(await requireActor(), { ...p, items: p.items as never });
  if (!res.ok) return fromResult(res);
  redirect(`/invoices/${res.data.id}`);
}

export async function issueAction(id: string) {
  return fromResult(await issueInvoice(await requireActor(), { id }), "Invoice issued", `/invoices/${id}`);
}

export async function sendAction(id: string, reminder: boolean, to?: string) {
  const r = await sendInvoiceEmail(await requireActor(), id, { reminder, to });
  revalidatePath(`/invoices/${id}`);
  return { ok: r.ok, message: r.message, at: Date.now() } as ActionState;
}

export async function markSentAction(id: string) {
  return fromResult(await markInvoiceSent(await requireActor(), { id }), "Marked as sent", `/invoices/${id}`);
}

export async function voidAction(id: string, reason: string) {
  return fromResult(await voidInvoice(await requireActor(), { id, reason }), "Invoice voided", `/invoices/${id}`);
}

export async function recordPaymentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(
      await recordPayment(await requireActor(), { invoiceId: o.invoiceId, amount: o.amount, tip: o.tip || "0", method: o.method as "cash", reference: o.reference, receivedOn: o.receivedOn }),
      "Payment recorded",
      `/invoices/${o.invoiceId}`,
    );
  });
}

export async function refundAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const res = await refundPayment(await requireActor(), { paymentId: o.paymentId, amount: o.amount, reason: o.reason });
    return fromResult(res, res.ok && res.data.status !== "succeeded" ? "Refund sent to Stripe — it will show as complete once Stripe confirms" : "Refund recorded", `/invoices/${o.invoiceId}`);
  });
}

export async function batchInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const ids = fd.getAll("jobId").map(String).filter((v) => /^[0-9a-f-]{36}$/.test(v));
    if (!ids.length) return { ok: false, message: "Pick at least one job.", at: Date.now() };
    const r = await invoiceJobsInBatch(actor, ids, fd.get("email") === "on");
    revalidatePath("/invoices");
    revalidatePath("/invoices/batch");
    const msg = `${r.created} ${r.created === 1 ? "invoice" : "invoices"} created${fd.get("email") === "on" ? `, ${r.emailed} emailed` : ""}.`;
    return { ok: r.created > 0, message: r.problems.length ? `${msg} ${r.problems.length} need a look: ${r.problems.slice(0, 3).join("; ")}` : msg, at: Date.now() };
  });
}

/** Which before and after look this invoice shows. Nothing is sent: customers see it the next time they open the invoice. */
export async function setInvoiceBeforeAfterAction(id: string, layout: string) {
  return fromResult(await setInvoiceBeforeAfter(await requireActor(), { id, layout } as never), "Photos updated", `/invoices/${id}`);
}

export async function deleteInvoicePhotoAction(invoiceId: string, fileId: string) {
  const { deleteFile } = await import("@/server/domain/files");
  return fromResult(await deleteFile(await requireActor(), { id: fileId }), "Photo removed", `/invoices/${invoiceId}`);
}

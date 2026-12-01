"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { createInvoice, createInvoiceFromJob, issueInvoice, markInvoiceSent, sendInvoiceEmail, voidInvoice } from "@/server/domain/invoices";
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

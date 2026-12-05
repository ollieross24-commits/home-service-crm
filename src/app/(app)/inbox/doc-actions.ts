"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { emailEstimateDraft, emailInvoiceDraft, emailPlanDraft, textEstimate, textInvoice, textPlanForSignature, type EmailDraft } from "@/server/domain/doc-texts";

type Kind = "estimate" | "invoice" | "invoice_reminder" | "plan";

/** Texts a document's customer link. Returns the real outcome (including "not sent" and why). */
export async function textDocumentAction(kind: Kind, id: string) {
  const actor = await requireActor();
  try {
    const r =
      kind === "estimate" ? await textEstimate(actor, id) : kind === "plan" ? await textPlanForSignature(actor, id) : await textInvoice(actor, id, { reminder: kind === "invoice_reminder" });
    revalidatePath(kind === "estimate" ? `/estimates/${id}` : kind === "plan" ? `/service-plans/${id}` : `/invoices/${id}`);
    return r;
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn't send the text" };
  }
}

/** Builds an email for the business to send from Gmail or their own mail app, and records the document as sent. */
export async function emailDraftAction(kind: Kind, id: string): Promise<EmailDraft> {
  const actor = await requireActor();
  try {
    const r = kind === "estimate" ? await emailEstimateDraft(actor, id) : kind === "plan" ? await emailPlanDraft(actor, id) : await emailInvoiceDraft(actor, id, { reminder: kind === "invoice_reminder" });
    revalidatePath(kind === "estimate" ? `/estimates/${id}` : kind === "plan" ? `/service-plans/${id}` : `/invoices/${id}`);
    return r;
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn't prepare the email" };
  }
}

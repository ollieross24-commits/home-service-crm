import "server-only";
import { formatMoney } from "@/lib/money";
import type { Actor } from "../_core/actor";
import { estimatePublicUrl, getEstimate, markEstimateSent } from "../estimates";
import { getInvoice, invoicePublicUrl, issueInvoice, markInvoiceSent } from "../invoices";
import { getPlan, preparePlanForSignature } from "../plans";
import { sendSms, type SendSmsResult } from "../inbox";

type Out = { ok: boolean; message: string; conversationId?: string };

const first = (name: string) => name.split(" ")[0] ?? "";

/** Texts are only counted as sent when Quo accepted them; otherwise the reason is returned and the document isn't marked sent. */
function outcome(r: Awaited<ReturnType<typeof sendSms>>, okMsg: string): Out & { delivered: boolean } {
  if (!r.ok) return { ok: false, message: r.error.message, delivered: false };
  const d: SendSmsResult = r.data;
  if (d.status === "sent" || d.status === "queued") return { ok: true, message: okMsg, conversationId: d.conversationId, delivered: true };
  return { ok: false, message: d.status === "not_sent" ? `Nothing was sent: ${d.error}` : `The text failed: ${d.error}`, conversationId: d.conversationId, delivered: false };
}

export async function textEstimate(actor: Actor, id: string): Promise<Out> {
  const est = await getEstimate(actor, id);
  const e = est.estimate;
  if (!est.recipientPhone) return { ok: false, message: "No phone number on file." };
  const url = estimatePublicUrl(e.publicToken);
  const body = `Hi ${first(est.recipientName)}, here's your estimate #${e.number} from ${actor.organizationName} for ${formatMoney(e.totalCents)}. Review and accept online${e.allowSelfBooking ? " and pick a time" : ""}: ${url}`;
  const r = outcome(await sendSms(actor, { customerId: e.customerId ?? undefined, phone: e.customerId ? undefined : est.recipientPhone, body, category: "estimate" }), "Estimate texted");
  if (r.delivered) await markEstimateSent(actor, { id, channel: "sms" });
  return r;
}

export async function textInvoice(actor: Actor, id: string, opts: { reminder?: boolean } = {}): Promise<Out> {
  let inv = await getInvoice(actor, id);
  if (inv.invoice.status === "void") return { ok: false, message: "This invoice is void." };
  if (!inv.customer.phone) return { ok: false, message: "This customer has no phone number." };
  if (inv.invoice.status === "draft") {
    const r = await issueInvoice(actor, { id });
    if (!r.ok) return { ok: false, message: r.error.message };
    inv = await getInvoice(actor, id);
  }
  const i = inv.invoice;
  const balance = i.totalCents - i.amountPaidCents;
  const url = invoicePublicUrl(i.publicToken);
  const body = opts.reminder
    ? `Hi ${first(inv.customer.displayName)}, a friendly reminder from ${actor.organizationName}: invoice #${i.number} has ${formatMoney(balance)} outstanding${i.dueDate ? ` (due ${i.dueDate})` : ""}. View and pay: ${url}`
    : `Hi ${first(inv.customer.displayName)}, here's invoice #${i.number} from ${actor.organizationName} for ${formatMoney(i.totalCents)}. View and pay online: ${url}`;
  const r = outcome(await sendSms(actor, { customerId: inv.customer.id, body, category: opts.reminder ? "invoice.reminder" : "invoice" }), opts.reminder ? "Reminder texted" : "Invoice texted");
  if (r.delivered) await markInvoiceSent(actor, { id, reminder: !!opts.reminder });
  return r;
}

export async function textPlanForSignature(actor: Actor, planId: string): Promise<Out & { url?: string }> {
  const p = await getPlan(actor, planId);
  if (!p.customer.phone) return { ok: false, message: "This customer has no phone number." };
  const prep = await preparePlanForSignature(actor, { id: planId, templateId: null });
  if (!prep.ok) return { ok: false, message: prep.error.message };
  const body = `Hi ${first(p.customer.displayName)}, here's your ${p.plan.name} from ${actor.organizationName}: ${p.plan.visitsPerTerm} visits at ${formatMoney(p.plan.perVisitSubtotalCents)} each (plus tax). Review and sign: ${prep.data.url}`;
  return { ...outcome(await sendSms(actor, { customerId: p.customer.id, body, category: "service_plan.agreement" }), "Agreement texted"), url: prep.data.url };
}

// ---------- Email from the business's own email app ----------

/** A ready-to-send email the business opens in Gmail or their own mail app. Squall never sends it itself. */
export type EmailDraft = { ok: true; to: string; subject: string; body: string; message: string } | { ok: false; message: string };

const sign = (actor: Actor) => `\n\nThanks,\n${actor.organizationName}`;

export async function emailEstimateDraft(actor: Actor, id: string): Promise<EmailDraft> {
  const est = await getEstimate(actor, id);
  const e = est.estimate;
  if (!est.recipientEmail) return { ok: false, message: "No email address on file." };
  const url = estimatePublicUrl(e.publicToken);
  const body = `Hi ${first(est.recipientName)},\n\nHere's estimate #${e.number} for ${formatMoney(e.totalCents)}. You can review it, choose any add-ons and accept it online${e.allowSelfBooking ? ", then pick a time that works for you" : ""}:\n\n${url}${sign(actor)}`;
  if (e.status === "draft") await markEstimateSent(actor, { id, channel: "email" });
  return { ok: true, to: est.recipientEmail, subject: `Estimate #${e.number} from ${actor.organizationName}`, body, message: "Estimate marked as sent. Press Send in your email." };
}

export async function emailInvoiceDraft(actor: Actor, id: string, opts: { reminder?: boolean } = {}): Promise<EmailDraft> {
  let inv = await getInvoice(actor, id);
  if (inv.invoice.status === "void") return { ok: false, message: "This invoice is void." };
  if (!inv.customer.email) return { ok: false, message: "This customer has no email address." };
  if (inv.invoice.status === "draft") {
    const r = await issueInvoice(actor, { id });
    if (!r.ok) return { ok: false, message: r.error.message };
    inv = await getInvoice(actor, id);
  }
  const i = inv.invoice;
  const balance = i.totalCents - i.amountPaidCents;
  const url = invoicePublicUrl(i.publicToken);
  const body = opts.reminder
    ? `Hi ${first(inv.customer.displayName)},\n\nA friendly reminder that invoice #${i.number} has ${formatMoney(balance)} outstanding${i.dueDate ? ` (due ${i.dueDate})` : ""}. You can view and pay it here:\n\n${url}${sign(actor)}`
    : `Hi ${first(inv.customer.displayName)},\n\nHere's invoice #${i.number} for ${formatMoney(i.totalCents)}${i.dueDate ? `, due ${i.dueDate}` : ""}. You can view and pay it online:\n\n${url}${sign(actor)}`;
  await markInvoiceSent(actor, { id, reminder: !!opts.reminder });
  return {
    ok: true,
    to: inv.customer.email ?? "",
    subject: opts.reminder ? `Reminder: invoice #${i.number} from ${actor.organizationName}` : `Invoice #${i.number} from ${actor.organizationName}`,
    body,
    message: opts.reminder ? "Reminder recorded. Press Send in your email." : "Invoice marked as sent. Press Send in your email.",
  };
}

export async function emailPlanDraft(actor: Actor, planId: string): Promise<EmailDraft> {
  const p = await getPlan(actor, planId);
  if (!p.customer.email) return { ok: false, message: "This customer has no email address." };
  const prep = await preparePlanForSignature(actor, { id: planId, templateId: null });
  if (!prep.ok) return { ok: false, message: prep.error.message };
  const body = `Hi ${first(p.customer.displayName)},\n\nHere's your ${p.plan.name}: ${p.plan.visitsPerTerm} visits at ${formatMoney(p.plan.perVisitSubtotalCents)} each (plus tax). You can review and sign it here:\n\n${prep.data.url}${sign(actor)}`;
  return { ok: true, to: p.customer.email, subject: `Your ${p.plan.name} from ${actor.organizationName}`, body, message: "Press Send in your email." };
}

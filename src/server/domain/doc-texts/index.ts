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

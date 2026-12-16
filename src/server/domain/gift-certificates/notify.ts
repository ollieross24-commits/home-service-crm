import "server-only";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, giftCertificateUses, giftCertificates, invoices } from "@/server/db/schema";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { can, type Actor } from "../_core/actor";
import { notFound, precondition } from "../_core/errors";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { sendSms } from "../inbox";
import { invoicePublicUrl } from "../invoices";
import { giftPublicUrl } from "./index";
import { loadOrg, renderCertificatePdf } from "./view";

export type NoticeResult = { status: "sent" | "not_sent" | "skipped"; detail?: string };

/**
 * Tells the customer about a gift certificate that was just used on their invoice: how much was applied, what they still owe,
 * and what's left on the certificate (with the updated certificate attached to the email). Only runs when the person applying
 * the code picks email and/or text, so nothing is ever sent unprompted.
 */
export async function notifyGiftApplied(actor: Actor, input: { useId: string; email: boolean; sms: boolean }): Promise<{ email: NoticeResult; sms: NoticeResult }> {
  if (!can(actor, "payments.collect")) throw precondition("You don't have permission to do that.");
  const db = systemDb();
  const [row] = await db
    .select({ use: giftCertificateUses, cert: giftCertificates, inv: invoices, customer: customers })
    .from(giftCertificateUses)
    .innerJoin(giftCertificates, eq(giftCertificates.id, giftCertificateUses.certificateId))
    .innerJoin(invoices, eq(invoices.id, giftCertificateUses.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(giftCertificateUses.id, input.useId), eq(giftCertificateUses.organizationId, actor.organizationId)));
  if (!row) throw notFound("Gift certificate use");
  const org = await loadOrg(actor.organizationId);
  if (!org) throw notFound("Business");

  const { use, cert, inv, customer } = row;
  const money = (n: number) => formatMoney(n, cert.currency);
  const balance = inv.totalCents - inv.amountPaidCents;
  const left = Math.max(0, (cert.valueCents ?? 0) - cert.usedCents);
  const certUrl = giftPublicUrl(cert.token);
  const invUrl = invoicePublicUrl(inv.publicToken);
  const first = customer.displayName.split(" ")[0] || "there";
  const invoiceLine = balance > 0 ? `Your balance on invoice #${inv.number} is now ${money(balance)}.` : `Invoice #${inv.number} is paid in full.`;
  const certLine = left > 0 ? `Gift certificate ${cert.code} has ${money(left)} left.` : `Gift certificate ${cert.code} is now fully used.`;

  const out: { email: NoticeResult; sms: NoticeResult } = { email: { status: "skipped" }, sms: { status: "skipped" } };

  if (input.email) {
    if (!customer.email) out.email = { status: "skipped", detail: "No email address on file for this customer." };
    else {
      const pdf = await renderCertificatePdf(org, cert);
      const rows = `<table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:16px 0">
        <tr><td style="padding:6px 0">Gift certificate applied</td><td style="padding:6px 0;text-align:right">${escapeHtml(money(use.amountCents))}</td></tr>
        <tr><td style="padding:6px 0">Left to pay on invoice #${inv.number}</td><td style="padding:6px 0;text-align:right;font-weight:700">${escapeHtml(money(balance))}</td></tr>
        <tr><td style="padding:6px 0;border-top:1px solid #e5e7eb">Left on gift certificate ${escapeHtml(cert.code)}</td><td style="padding:6px 0;border-top:1px solid #e5e7eb;text-align:right;font-weight:700">${escapeHtml(money(left))}</td></tr></table>`;
      const r = await sendEmail({
        organizationId: org.id,
        to: customer.email,
        subject: `Gift certificate applied to your ${org.name} invoice`,
        html: emailLayout({
          businessName: org.name,
          heading: "Your gift certificate was applied",
          bodyHtml: `<p>Hi ${escapeHtml(first)}, we took ${escapeHtml(money(use.amountCents))} off invoice #${inv.number} with your gift certificate.</p>${rows}<p>${escapeHtml(certLine)} Your updated certificate is attached, and you can open it any time with the button below.</p>${balance > 0 ? `<p><a href="${escapeHtml(invUrl)}">View or pay the rest of your invoice</a></p>` : ""}`,
          action: { label: "Open your gift certificate", url: certUrl },
        }),
        text: [`Hi ${first}, ${org.name} took ${money(use.amountCents)} off invoice #${inv.number} with a gift certificate.`, invoiceLine, certLine, "", `Your certificate: ${certUrl}`, balance > 0 ? `Your invoice: ${invUrl}` : ""].filter((x) => x !== "").join("\n"),
        category: "gift_certificate.applied",
        entityType: "gift_certificate",
        entityId: cert.id,
        replyTo: org.email ?? undefined,
        attachments: [{ filename: `${cert.code}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" }],
      });
      out.email = r.status === "sent" ? { status: "sent" } : { status: "not_sent", detail: r.error ?? "Email isn't set up for this business, so it was recorded but not sent." };
    }
  }

  if (input.sms) {
    if (!can(actor, "inbox.send")) out.sms = { status: "skipped", detail: "You don't have permission to send texts." };
    else if (!customer.phone) out.sms = { status: "skipped", detail: "No phone number on file for this customer." };
    else {
      const body = `${org.name}: ${money(use.amountCents)} from gift certificate ${cert.code} was applied to invoice #${inv.number}. ${invoiceLine} ${certLine} Certificate: ${certUrl}${balance > 0 ? ` Invoice: ${invUrl}` : ""}`;
      const r = await sendSms(actor, { customerId: customer.id, body, category: "gift_certificate" });
      if (!r.ok) out.sms = { status: "not_sent", detail: r.error.message };
      else out.sms = r.data.status === "sent" || r.data.status === "queued" ? { status: "sent" } : { status: "not_sent", detail: r.data.error };
    }
  }
  return out;
}

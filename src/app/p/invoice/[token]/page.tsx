import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicInvoice } from "@/server/domain/invoices";
import { cardAccountFor } from "@/server/domain/payments";
import { InvoiceDocument } from "@/components/crm/invoice-document";
import { Alert } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { PayPanel } from "./pay-panel";
import { resolveDocStyle } from "@/lib/doc-style";
import { publicInvoicePairs } from "@/server/domain/files/pairs";
import { invoiceBaLayout } from "@/lib/before-after";
import { PrintDocButton } from "@/components/crm/print-doc-button";

export const metadata: Metadata = { title: "Invoice" };

export default async function PublicInvoicePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ checkout?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const d = await getPublicInvoice(token);
  if (!d) notFound();
  const i = d.invoice;
  const tz = d.org.timezone;
  const card = !!cardAccountFor(d.org);
  const docs = d.org.settings.documents;
  const baLayout = invoiceBaLayout(i.beforeAfterLayout, { layout: docs?.beforeAfter, onInvoices: docs?.photosOnInvoices });
  const pairs = baLayout ? await publicInvoicePairs(token) : [];
  return (
    <div className="mx-auto max-w-3xl space-y-5 [&>*:not(article)]:print:hidden">
      {sp.checkout === "success" && i.status !== "paid" && (
        <Alert tone="info" title="Payment processing">Thanks! We&apos;re waiting for confirmation from the card processor. This page will show &quot;Paid&quot; once it&apos;s confirmed — refresh in a moment.</Alert>
      )}
      {i.status === "paid" && <Alert tone="success" title="Paid in full — thank you!" />}
      {sp.checkout === "cancelled" && i.status !== "paid" && <Alert tone="warning">Payment was cancelled. You haven&apos;t been charged.</Alert>}
      {i.status === "void" && <Alert tone="warning">This invoice was cancelled. Nothing is owed.</Alert>}
      <div className="flex justify-end print:hidden">
        <PrintDocButton />
      </div>
      {d.balanceCents > 0 && i.status !== "void" && <PayPanel token={token} balanceCents={d.balanceCents} cardEnabled={card} businessName={d.org.name} />}
      <InvoiceDocument
        org={d.org}
        number={i.number}
        status={i.status}
        issued={i.issuedAt ? formatInTz(i.issuedAt, tz, "MMMM d, yyyy") : null}
        due={i.dueDate}
        customer={{ name: d.customer.displayName, email: d.customer.email }}
        address={d.address ? [d.address.line1, d.address.city, d.address.province].filter(Boolean).join(", ") : null}
        items={d.items.map((it) => ({ ...it, quantity: Number(it.quantity) }))}
        totals={{ subtotalCents: i.subtotalCents, discountCents: i.discountCents, taxCents: i.taxCents, totalCents: i.totalCents, paidCents: i.amountPaidCents, refundedCents: i.amountRefundedCents, tipCents: i.tipCents }}
        notes={i.notes}
        terms={i.terms}
        paymentInstructions={d.org.settings.paymentInstructions}
        beforeAfter={baLayout && pairs.length ? { layout: baLayout, pairs: pairs.map((p) => ({ before: `/p/invoice/${token}/photo/${p.before}`, after: `/p/invoice/${token}/photo/${p.after}` })) } : null}
        style={resolveDocStyle(d.org.settings.documents, d.org.branding?.primaryColor)}
      />
    </div>
  );
}

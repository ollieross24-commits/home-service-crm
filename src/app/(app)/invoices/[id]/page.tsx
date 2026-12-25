import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { emailStatus } from "@/server/integrations/email";
import { quoStatus } from "@/server/integrations/sms/quo-connect";
import { getInvoice } from "@/server/domain/invoices";
import { getOrganization } from "@/server/domain/organizations";
import { DomainError } from "@/server/domain/_core/errors";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { InvoiceStatusBadge } from "@/components/crm/status";
import { InvoiceDocument } from "@/components/crm/invoice-document";
import { resolveDocStyle } from "@/lib/doc-style";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { InvoiceActions, PaymentRow } from "./invoice-actions";
import { InvoicePhotos } from "./invoice-photos";
import { listEntityFiles } from "@/server/domain/files";
import { BA_LAYOUTS, invoiceBaLayout, pairPhotos } from "@/lib/before-after";
import { referralCardsOn } from "@/server/domain/referrals/cards";

export const metadata: Metadata = { title: "Invoice" };

const METHOD: Record<string, string> = { cash: "Cash", etransfer: "e-Transfer", cheque: "Cheque", card: "Card", other: "Other" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("invoices.view");
  const { id } = await params;
  const d = await getInvoice(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const org = await getOrganization(actor);
  const i = d.invoice;
  const tz = actor.timezone;
  // The job's before and after photos, matched up, and the look this invoice gives them.
  const jobFiles = i.jobId ? await listEntityFiles(actor, "job", i.jobId) : [];
  const ownFiles = await listEntityFiles(actor, "invoice", id);
  const pairs = pairPhotos([...jobFiles, ...ownFiles]);
  const docs = org.settings.documents;
  const baLayout = invoiceBaLayout(i.beforeAfterLayout, { layout: docs?.beforeAfter, onInvoices: docs?.photosOnInvoices });
  const defaultLabel = invoiceBaLayout(null, { layout: docs?.beforeAfter, onInvoices: docs?.photosOnInvoices }) ? (BA_LAYOUTS.find((l) => l.key === invoiceBaLayout(null, { layout: docs?.beforeAfter, onInvoices: true }))?.name ?? "on") : "no photos";
  const overdue = !!i.dueDate && i.dueDate < fmtTz(new Date(), tz, "yyyy-MM-dd") && ["open", "partially_paid"].includes(i.status);
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[13px] text-muted-foreground">
            <Link href="/invoices" className="hover:underline">
              Invoices
            </Link>{" "}
            /
          </p>
          <h1 className="mt-0.5 flex items-center gap-2 text-[22px] font-semibold tracking-tight">
            Invoice #{i.number} <InvoiceStatusBadge status={i.status} overdue={overdue} />
          </h1>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            <Link href={`/customers/${d.customer.id}`} className="text-primary hover:underline">
              {d.customer.displayName}
            </Link>
            {i.jobId && (
              <>
                {" · "}
                <Link href={`/jobs/${i.jobId}`} className="text-primary hover:underline">
                  View job
                </Link>
              </>
            )}
          </p>
        </div>
        <InvoiceActions
          emailConnected={(await emailStatus(actor.organizationId)).connected}
          cardsOn={await referralCardsOn(actor.organizationId)}
          gift={{ currency: actor.currency, customer: { name: d.customer.displayName, email: d.customer.email, phone: d.customer.phone }, canText: can(actor, "inbox.send") && (await quoStatus(actor.organizationId)).connected }}
          invoice={{ id, status: i.status, balanceCents: d.balanceCents, publicUrl: d.publicUrl, email: d.customer.email }}
          perms={{ send: can(actor, "invoices.send"), collect: can(actor, "payments.collect"), void: can(actor, "invoices.void"), history: can(actor, "audit.view") }}
        />
      </div>
      {i.status === "draft" && <Alert tone="info">This is a draft. Nothing is posted to your books and the customer can&apos;t see it until you issue or send it.</Alert>}
      {i.status === "void" && <Alert tone="warning">Voided {i.voidedAt ? fmtTz(i.voidedAt, tz, "MMM d, yyyy") : ""}: {i.voidReason}</Alert>}
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <InvoiceDocument
          org={org}
          number={i.number}
          status={i.status}
          issued={i.issuedAt ? fmtTz(i.issuedAt, tz, "MMMM d, yyyy") : null}
          due={i.dueDate}
          customer={{ name: d.customer.displayName, email: d.customer.email }}
          address={d.address ? [d.address.line1, d.address.city, d.address.province].filter(Boolean).join(", ") : null}
          items={d.items.map((it) => ({ ...it, quantity: Number(it.quantity) }))}
          totals={{ subtotalCents: i.subtotalCents, discountCents: i.discountCents, taxCents: i.taxCents, totalCents: i.totalCents, paidCents: i.amountPaidCents, refundedCents: i.amountRefundedCents, tipCents: i.tipCents }}
          notes={i.notes}
          terms={i.terms}
          paymentInstructions={org.settings.paymentInstructions}
          beforeAfter={baLayout && pairs.length ? { layout: baLayout, pairs: pairs.map((p) => ({ before: `/api/files/${p.before}`, after: `/api/files/${p.after}` })) } : null}
          style={resolveDocStyle(org.settings.documents, org.branding?.primaryColor)}
        />
        <div className="space-y-5">
          <InvoicePhotos invoiceId={id} jobId={i.jobId} pairCount={pairs.length} ownPhotos={ownFiles.filter((f) => f.kind === "photo_before" || f.kind === "photo_after").map((f) => ({ id: f.id, kind: f.kind }))} own={i.beforeAfterLayout} shown={!!baLayout} defaultLabel={defaultLabel} canEdit={can(actor, "invoices.edit")} />
          <Card>
            <CardHeader title="Payments" />
            {d.payments.length === 0 ? (
              <CardBody className="text-[13.5px] text-muted-foreground">No payments yet.</CardBody>
            ) : (
              <ul className="divide-y divide-border">
                {d.payments.map(({ payment: p, recordedByName }) => {
                  const refunded = d.refunds.filter((r) => r.paymentId === p.id && r.status === "succeeded").reduce((s, r) => s + r.amountCents, 0);
                  const pendingRefund = d.refunds.some((r) => r.paymentId === p.id && r.status === "pending");
                  return (
                    <li key={p.id} className="px-5 py-3 text-[13.5px]">
                      <div className="flex items-center justify-between">
                        <span className="font-medium tabular">{formatMoney(p.amountCents)}</span>
                        <Badge tone={p.status === "succeeded" ? "success" : p.status === "failed" ? "danger" : "neutral"}>{p.status === "succeeded" ? (p.reference?.startsWith("Gift certificate ") ? "Gift certificate" : METHOD[p.method]) : p.status}</Badge>
                      </div>
                      <p className="text-[12.5px] text-muted-foreground">
                        {p.receivedAt ? fmtTz(p.receivedAt, tz, "MMM d, yyyy") : fmtTz(p.createdAt, tz, "MMM d, yyyy")}
                        {p.tipCents > 0 && ` · tip ${formatMoney(p.tipCents)}`}
                        {p.reference && ` · ${p.reference}`}
                        {recordedByName && ` · by ${recordedByName}`}
                        {p.provider === "stripe" && " · Stripe"}
                      </p>
                      {p.failureReason && <p className="text-[12.5px] text-danger">{p.failureReason}</p>}
                      {refunded > 0 && <p className="text-[12.5px] text-warning">Refunded {formatMoney(refunded)}</p>}
                      {pendingRefund && <p className="text-[12.5px] text-muted-foreground">Refund waiting for Stripe confirmation</p>}
                      {p.status === "succeeded" && can(actor, "payments.refund") && refunded < p.amountCents && <PaymentRow invoiceId={id} paymentId={p.id} maxCents={p.amountCents - refunded} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Activity" />
            <CardBody className="space-y-1.5 text-[13px] text-muted-foreground">
              <p>Created {fmtTz(i.createdAt, tz, "MMM d, h:mm a")}{d.createdByName ? ` by ${d.createdByName}` : ""}</p>
              {i.issuedAt && <p>Issued {fmtTz(i.issuedAt, tz, "MMM d, h:mm a")}</p>}
              {i.sentAt && <p>Sent {fmtTz(i.sentAt, tz, "MMM d, h:mm a")}</p>}
              {i.viewedAt && <p>Viewed by customer {fmtTz(i.viewedAt, tz, "MMM d, h:mm a")}</p>}
              {i.lastReminderAt && <p>Reminder #{i.remindersSent} sent {fmtTz(i.lastReminderAt, tz, "MMM d, h:mm a")}</p>}
              {i.paidAt && <p>Paid in full {fmtTz(i.paidAt, tz, "MMM d, h:mm a")}</p>}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

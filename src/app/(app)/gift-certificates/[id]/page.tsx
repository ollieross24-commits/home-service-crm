import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getGiftCertificate, giftPublicUrl } from "@/server/domain/gift-certificates";
import { certificateView, loadOrg } from "@/server/domain/gift-certificates/view";
import { remainingCents } from "@/lib/gift-certificates";
import { CertificateSide } from "@/components/gift-certificates/certificate-art";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { GiftControls } from "./gift-controls";

export const metadata: Metadata = { title: "Gift certificate" };

export default async function GiftCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission(["invoices.view", "payments.collect"]);
  const { id } = await params;
  const d = await getGiftCertificate(actor, id).catch(() => null);
  const org = await loadOrg(actor.organizationId);
  if (!d || !org) notFound();
  const { cert, uses, customer } = d;
  const view = await certificateView(org, cert);
  const money = (c: number) => formatMoney(c, cert.currency);
  const left = remainingCents(cert);
  const manage = can(actor, "invoices.create");
  const status = cert.status === "void" ? { l: "Void", t: "danger" as const } : cert.status === "used" ? { l: "Used", t: "neutral" as const } : cert.status === "draft" ? { l: "No value yet", t: "warning" as const } : { l: "Active", t: "success" as const };
  const ship = cert.shipTo as { name?: string; line1?: string; line2?: string; city?: string; province?: string; postalCode?: string; country?: string } | null;
  return (
    <>
      <Link href="/gift-certificates" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Gift certificates
      </Link>
      <PageHeader
        title={<span className="font-mono">{cert.code}</span>}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={status.t}>{status.l}</Badge>
            {cert.source === "online" && <Badge>Bought online</Badge>}
            {cert.valueCents != null && (
              <span>
                {money(left)} left of {money(cert.valueCents)}
              </span>
            )}
          </span>
        }
        actions={
          <>
            <a href={`/api/gift-certificates/${cert.id}/pdf`} className={buttonVariants({ variant: "secondary" })}>
              <Download /> PDF
            </a>
            <Link href={`/print/gift/${cert.id}`} target="_blank" className={buttonVariants()}>
              <Printer /> Print
            </Link>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card className="overflow-hidden p-0">
            <CertificateSide side="front" c={view} />
          </Card>
          <Card className="overflow-hidden p-0">
            <CertificateSide side="back" c={view} />
          </Card>
          <p className="text-[12.5px] text-muted-foreground">Print on card stock, both sides. The number on it is the same one logged here, so anyone can check it.</p>
        </div>
        <div className="space-y-4">
          {manage && <GiftControls cert={{ id: cert.id, status: cert.status, valueCents: cert.valueCents, toName: cert.toName ?? "", fromName: cert.fromName ?? "", showNames: cert.showNames, message: cert.message ?? "", notes: cert.notes ?? "", delivery: cert.delivery, shippedAt: cert.shippedAt ? cert.shippedAt.toISOString() : null, link: giftPublicUrl(cert.token), canLink: cert.source === "online", customer: customer ? { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone, address: null } : null }} />}
          {(cert.purchaserName || cert.purchaserEmail) && (
            <Card className="p-4 text-[13.5px]">
              <h3 className="mb-1.5 text-[13px] font-semibold">Bought by</h3>
              <p>{cert.purchaserName}</p>
              <p className="text-muted-foreground">{cert.purchaserEmail}</p>
              {cert.recipientEmail && <p className="mt-1 text-muted-foreground">Sent to {cert.recipientEmail}</p>}
            </Card>
          )}
          {cert.delivery === "shipped" && ship && (
            <Card className="p-4 text-[13.5px]">
              <h3 className="mb-1.5 text-[13px] font-semibold">Ship to {cert.shippedAt && <Badge tone="success">Shipped</Badge>}</h3>
              <p>{ship.name}</p>
              <p>{ship.line1}</p>
              {ship.line2 && <p>{ship.line2}</p>}
              <p>{[ship.city, ship.province, ship.postalCode].filter(Boolean).join(", ")}</p>
              {ship.country && <p>{ship.country}</p>}
            </Card>
          )}
          <Card>
            <div className="border-b border-border px-4 py-3 text-[13px] font-semibold">Used</div>
            {uses.length === 0 ? (
              <p className="px-4 py-4 text-[13px] text-muted-foreground">Not used yet. Use it from an invoice and it shows here.</p>
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>When</TH>
                    <TH>Invoice</TH>
                    <TH className="text-right">Amount</TH>
                  </TR>
                </THead>
                <TBody>
                  {uses.map((u) => (
                    <TR key={u.id}>
                      <TD className="whitespace-nowrap text-muted-foreground">{fmtTz(u.createdAt, actor.timezone, "MMM d, yyyy")}</TD>
                      <TD>{u.invoiceId ? <Link href={`/invoices/${u.invoiceId}`} className="text-primary hover:underline">{u.invoiceNumber ? `#${u.invoiceNumber}` : "Invoice"}</Link> : "—"}</TD>
                      <TD className="text-right tabular">{money(u.amountCents)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

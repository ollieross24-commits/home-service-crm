import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { orderDetail } from "@/server/domain/outbound";
import { requireOutboundPage } from "../../../gate";
import { OrderActions, OrderProblem } from "./actions-bar";

export const metadata: Metadata = { title: "Order" };

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireOutboundPage("leads.view");
  if (!z.uuid().safeParse(id).success) notFound();
  const { order: o, invoice, prospect, meeting, subscription: sub, url } = await orderDetail(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const edit = can(actor, "leads.edit");
  const money = (n: number) => formatMoney(n, o.currency);
  const at = (d: Date) => formatInTz(d, actor.timezone, "EEEE, MMMM d 'at' h:mm a");
  const refunded = invoice?.refundedCents ?? 0;
  const row = (label: string, value: string, bold = false) => (
    <div className={cn("flex items-baseline justify-between gap-4", bold && "border-t border-border pt-3 text-[15px] font-semibold")}>
      <dt className={bold ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  return (
    <>
      <Link href="/outbound/shop?tab=orders" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Orders
      </Link>
      <PageHeader
        title={o.number ? `Order ${o.number}` : `Order from ${o.name}`}
        description={o.status === "paid" ? `Paid on ${at(o.paidAt!)}.${refunded ? ` ${money(refunded)} was refunded.` : ""}` : o.status === "left" ? `Started on ${at(o.createdAt)} and never paid.` : `Started on ${at(o.createdAt)}. They're on the payment page.`}
        actions={edit && o.status === "paid" && <OrderActions id={o.id} url={url!} ships={!!o.shipTo} sent={!!o.shippedAt} />}
      />
      {o.problem && <OrderProblem id={o.id} problem={o.problem} canEdit={edit} />}
      <div className="grid items-start gap-4 lg:grid-cols-[1.7fr_1fr]">
        <Card>
          <CardHeader title={o.requestId ? "What you asked them to pay" : "What they ordered"} actions={invoice && can(actor, "invoices.view") && <Link href={`/invoices/${invoice.id}`} className="text-[13px] text-primary hover:underline">Invoice {invoice.number}</Link>} />
          <CardBody className="space-y-4 text-[14px]">
            <ul className="divide-y divide-border">
              {o.lines.map((l, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0">
                  <span>{l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name}</span>
                  <span className="tabular-nums">{money(l.unitCents * l.quantity)}</span>
                </li>
              ))}
            </ul>
            {meeting && (
              <p>
                {meeting.status === "held" ? "Holding " : meeting.status === "canceled" ? "Canceled, it was on " : meeting.status === "lapsed" ? "The time they picked was " : "Booked for "}
                {at(meeting.startsAt)}. {["booked", "canceled"].includes(meeting.status) && <Link href="/outbound/bookings" className="text-primary hover:underline">See your meetings</Link>}
              </p>
            )}
            <dl className="space-y-2">
              {o.discountCents > 0 && row(`Code ${o.couponCode ?? ""}`.trim(), `-${money(o.discountCents)}`)}
              {o.shippingCents > 0 && row("Shipping", money(o.shippingCents))}
              {o.taxCents > 0 && row("Tax", money(o.taxCents))}
              {row("Total", money(o.totalCents), true)}
            </dl>
            {sub && (
              <p>
                {o.renewal ? "A repeat payment. " : ""}
                {money(sub.totalCents)} every {sub.every}
                {sub.payments ? `, ${Math.min(sub.paidCount, sub.payments)} of ${sub.payments} payments made` : ""}.{sub.status === "late" ? " The last payment didn't go through." : sub.status === "ended" ? " It has ended." : sub.stopping ? " It's stopping." : ""}{" "}
                {o.renewal && <><Link href={`/outbound/shop/orders/${sub.orderId}`} className="text-primary hover:underline">See the first order</Link>{" or "}</>}
                <Link href="/outbound/shop?tab=subscriptions" className="text-primary hover:underline">{o.renewal ? "all subscriptions" : "See all subscriptions"}</Link>.
              </p>
            )}
            {invoice && o.status === "paid" && !refunded && <p className="text-[12.5px] text-muted-foreground">To give the money back, refund the payment on the invoice. {sub ? "That doesn't stop the payments after it. Stop those under Subscriptions." : meeting ? "The meeting stays booked until you cancel it." : "Their order page then stops showing what they bought."}{o.places.length > 0 && " Their place in the course stays, so take that away in the course if they shouldn't keep it."}</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Buyer" />
          <CardBody className="space-y-3 text-[14px]">
            <div>
              <p className="font-medium">{prospect ? <Link href={`/outbound/prospects/${prospect.id}`} className="hover:underline">{o.name}</Link> : o.name}</p>
              {o.company && <p className="text-muted-foreground">{o.company}</p>}
              <p className="break-all"><a href={`mailto:${o.email}`} className="hover:underline">{o.email}</a></p>
              {o.phone && <p><a href={`tel:+1${o.phone}`} className="tabular-nums hover:underline">{formatPhone(o.phone)}</a></p>}
            </div>
            {o.shipTo && (
              <div className="border-t border-border pt-3">
                <p className="font-medium">{o.shippedAt ? `Sent on ${formatInTz(o.shippedAt, actor.timezone, "MMMM d")} to` : "Send to"}</p>
                <address className="not-italic text-muted-foreground">
                  {o.shipTo.line1}
                  {o.shipTo.line2 && <>, {o.shipTo.line2}</>}
                  <br />
                  {o.shipTo.city}, {o.shipTo.region} {o.shipTo.postalCode}
                  <br />
                  {o.shipTo.country === "CA" ? "Canada" : "United States"}
                </address>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

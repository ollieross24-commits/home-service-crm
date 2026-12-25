import type { Metadata, Viewport } from "next";
import { cache, type ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { HEADLINE } from "@/components/landing/fonts";
import { RichText } from "@/components/learn/rich-text";
import { EmptyCart } from "@/components/shop/cart";
import { StillChecking } from "@/components/shop/still-checking";
import { ShopFrame, shopWrap } from "@/components/shop/view";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PlanButtons } from "./plan";
import { publicOrder, type Due, type OrderPage } from "@/server/domain/outbound/orders";

type Props = { params: Promise<{ token: string }> };
const load = cache(publicOrder);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const o = await load((await params).token);
  return { title: { absolute: o ? `${o.asked ? "Your payment" : "Your order"} | ${o.org.name}` : "Page not found" }, robots: { index: false, follow: false }, referrer: "no-referrer" };
}
// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

const TITLE = { pending: "Checking your payment", paid: "Thanks, it's yours", left: "This order wasn't paid", refunded: "This order was refunded" };
/** For a payment somebody asked them for, where nothing was picked in a shop. */
const ASKED = { ...TITLE, paid: "Thanks, that's paid", left: "This wasn't paid", refunded: "This was refunded" };
const go = "inline-flex min-h-12 items-center justify-center rounded-md bg-primary px-6 py-2.5 text-[16px] font-medium text-primary-foreground";

export default async function OrderPageView({ params }: Props) {
  const o = await load((await params).token);
  if (!o) notFound();
  // Booked and paid: the meeting has a page of its own.
  if (o.state === "paid" && o.meeting?.url) redirect(new URL(o.meeting.url).pathname);
  const { token } = await params;
  const h = HEADLINE[o.style.type];
  const contact = o.org.email ? (
    <a href={`mailto:${o.org.email}`} className="underline underline-offset-4">
      {o.org.email}
    </a>
  ) : null;
  // Somebody who has been paying for a while comes back to look after it, not to be thanked for an order.
  const back = !!o.plan && (o.plan.state !== "active" || o.plan.paidCount > 1);
  return (
    <div className="[&>div]:min-h-dvh">
      <ShopFrame shop={{ title: o.org.name, slug: o.slug, intro: null, style: o.style, live: o.shop !== null }} org={o.org}>
        {o.state === "paid" && !o.meeting && !o.asked && <EmptyCart shopId={o.shopId} />}
        <div className={cn(shopWrap, "grid gap-x-14 gap-y-10 pb-16 pt-10 @3xl:grid-cols-[1.35fr_1fr] @3xl:pb-24 @3xl:pt-16")}>
          <div className="min-w-0">
            <h1 className={cn(h.face, "text-balance text-[34px] leading-[1.08] @3xl:text-[46px]", o.style.type === "sign" && "text-[44px] leading-none @3xl:text-[60px]")}>{o.state === "paid" && o.meeting ? "We got your payment" : o.state === "paid" && back ? "Your order" : (o.asked ? ASKED : TITLE)[o.state]}</h1>
            {o.state === "pending" && <StillChecking email={o.org.email} />}
            {o.state === "paid" && !back && <p className="mt-4 max-w-[56ch] text-[17.5px] leading-relaxed text-muted-foreground">{o.meeting ? <>The time you picked was given to somebody else before your payment came through, so you don&apos;t have a time yet. {o.org.name} knows.{contact && <> Write to {contact} to pick another time or get your money back.</>}</> : o.receipt ? "Your receipt is on its way by email, with a link back to this page." : o.asked ? "Save this page. It's your receipt." : "Save this page. It has everything that comes with your order."}</p>}
            {o.state === "left" && (
              <p className="mt-4 max-w-[56ch] text-[17.5px] leading-relaxed text-muted-foreground">
                Nothing was charged{o.asked ? "" : o.meeting ? ", and your time is open to others again" : ", and what you picked is for sale again"}.{contact && <> If you think you did pay, write to {contact}.</>}
              </p>
            )}
            {o.state === "refunded" && (
              <p className="mt-4 max-w-[56ch] text-[17.5px] leading-relaxed text-muted-foreground">
                The money goes back to the card you paid with. Banks can take a few days to show it.{contact && <> Questions? Write to {contact}.</>}
              </p>
            )}
            {o.state === "left" && o.meeting?.again && (
              <Link href={o.meeting.again} prefetch={false} className={cn(go, "mt-7")}>
                Pick a time
              </Link>
            )}
            {o.state === "left" && o.asked?.again && (
              <Link href={o.asked.again} prefetch={false} className={cn(go, "mt-7")}>
                Pay it now
              </Link>
            )}
            {o.state === "left" && !o.meeting && !o.asked && o.shop && (
              <Link href={`/shop/${o.shop}`} prefetch={false} className={cn(go, "mt-7")}>
                Back to the shop
              </Link>
            )}
            {o.ship && o.state === "paid" && <p className="mt-6 text-[16.5px]">{o.ship.sentAt ? `Sent to ${o.ship.city} on ${formatInTz(o.ship.sentAt, o.org.timezone, "MMMM d")}.` : `We'll send it to your address in ${o.ship.city}.`}</p>}
            {o.plan && <Plan o={o} p={o.plan} token={token} contact={contact} />}
            {o.due.length > 0 && (
              <ul className="mt-9 divide-y divide-border border-y border-border">
                {o.due.map((d, i) => (
                  <li key={i} className="py-7">
                    <Handover d={d} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Receipt o={o} />
        </div>
      </ShopFrame>
    </div>
  );
}

/** Something they pay for every month or year: how it stands, and the way to change or stop it. */
function Plan({ o, p, token, contact }: { o: OrderPage; p: NonNullable<OrderPage["plan"]>; token: string; contact: ReactNode }) {
  const each = formatMoney(p.totalCents, o.currency);
  const day = p.paidUntil ? formatInTz(p.paidUntil, o.org.timezone, "MMMM d, yyyy") : null;
  const says = {
    active: p.payments ? `${p.paidCount} of ${p.payments} payments made. The next ${each} is charged to your card on ${day}.` : `${each} every ${p.every}. The next payment is on ${day}.`,
    late: `The last payment of ${each} didn't go through. We try again over the next few days. If your card is new or ran out, change it here.`,
    stopping: `You've stopped this. You have it until ${day}, and you won't be charged again.`,
    ended: `This ended${p.endedAt ? ` on ${formatInTz(p.endedAt, o.org.timezone, "MMMM d, yyyy")}` : ""}. There are no more payments.`,
    paid_off: `All ${p.payments} payments are made. There's nothing left to pay.`,
  }[p.state];
  return (
    <section aria-label="Your payments" className={cn("mt-9 rounded-lg border p-5 @3xl:p-6", p.state === "late" ? "border-danger" : "border-border-strong")}>
      <h2 className="text-[20px] font-semibold leading-snug">{p.name}</h2>
      <p className="mt-2 max-w-[52ch] text-[16.5px] leading-relaxed">{says}</p>
      {p.payments !== null && ["active", "late"].includes(p.state) && contact && <p className="mt-2 text-[15px] text-muted-foreground">It&apos;s one price in {p.payments} payments. To change that, write to {contact}.</p>}
      {["active", "late", "stopping"].includes(p.state) && <PlanButtons token={token} canStop={p.payments === null} stopping={p.state === "stopping"} late={p.state === "late"} until={day} />}
    </section>
  );
}

/** What comes with one of the things they bought. */
function Handover({ d }: { d: Due }) {
  return (
    <>
      <h2 className="text-[20px] font-semibold leading-snug">{d.name}</h2>
      {d.thanks && (
        <div className="mt-3">
          <RichText body={d.thanks} />
        </div>
      )}
      {(d.link || d.course?.url || d.booking) && (
        <div className="mt-5 flex flex-wrap gap-3">
          {d.link && (
            <a href={d.link.url} rel="noopener noreferrer" target="_blank" className={go}>
              {d.link.label}
            </a>
          )}
          {d.course?.url && (
            <a href={d.course.url} className={go}>
              Start {d.course.title}
            </a>
          )}
          {d.booking && (
            <Link href={d.booking.url} prefetch={false} className={go}>
              Pick a time
            </Link>
          )}
        </div>
      )}
      {d.course && !d.course.url && <p className="mt-3 text-[16px] text-muted-foreground">{d.course.open ? `Your link to ${d.course.title} is in your email.` : `${d.course.title} isn't open yet. Your place is saved.`}</p>}
    </>
  );
}

function Receipt({ o }: { o: OrderPage }) {
  const money = (n: number) => formatMoney(n, o.currency);
  const row = (label: string, value: string, bold = false) => (
    <div key={label} className={cn("flex items-baseline justify-between gap-4", bold ? "border-t border-border pt-3 text-[17px] font-semibold" : "text-[15.5px]")}>
      <dt className="min-w-0">{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
  return (
    <section aria-label={o.asked ? "Your payment" : "Your order"} className="self-start rounded-lg bg-surface-2 p-5 @3xl:p-6">
      <h2 className="text-[17px] font-semibold">{o.number ? `${o.asked ? "Receipt for order" : "Order"} ${o.number}` : o.asked ? "Your payment" : "Your order"}</h2>
      <dl className="mt-4 space-y-2.5">
        {o.lines.map((l, i) => (
          <div key={i} className="flex items-baseline justify-between gap-4 text-[15.5px]">
            <dt className="min-w-0">{l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name}</dt>
            <dd className="shrink-0 tabular-nums">{money(l.unitCents * l.quantity)}</dd>
          </div>
        ))}
        {o.discountCents > 0 && row(`Code ${o.couponCode ?? ""}`.trim(), `-${money(o.discountCents)}`)}
        {o.shippingCents > 0 && row("Shipping", money(o.shippingCents))}
        {o.taxCents > 0 && row("Tax", money(o.taxCents))}
        {row(o.state === "paid" ? (o.plan ? "First payment" : "Total paid") : "Total", money(o.totalCents), true)}
      </dl>
    </section>
  );
}

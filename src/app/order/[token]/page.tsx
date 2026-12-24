import type { Metadata, Viewport } from "next";
import { cache } from "react";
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
import { publicOrder, type Due, type OrderPage } from "@/server/domain/outbound/orders";

type Props = { params: Promise<{ token: string }> };
const load = cache(publicOrder);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const o = await load((await params).token);
  return { title: { absolute: o ? `Your order | ${o.org.name}` : "Page not found" }, robots: { index: false, follow: false }, referrer: "no-referrer" };
}
// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

const TITLE = { pending: "Checking your payment", paid: "Thanks, it's yours", left: "This order wasn't paid", refunded: "This order was refunded" };
const go = "inline-flex min-h-12 items-center justify-center rounded-md bg-primary px-6 py-2.5 text-[16px] font-medium text-primary-foreground";

export default async function OrderPageView({ params }: Props) {
  const o = await load((await params).token);
  if (!o) notFound();
  // Booked and paid: the meeting has a page of its own.
  if (o.state === "paid" && o.meeting?.url) redirect(new URL(o.meeting.url).pathname);
  const h = HEADLINE[o.style.type];
  const contact = o.org.email ? (
    <a href={`mailto:${o.org.email}`} className="underline underline-offset-4">
      {o.org.email}
    </a>
  ) : null;
  return (
    <div className="[&>div]:min-h-dvh">
      <ShopFrame shop={{ title: o.org.name, slug: o.slug, intro: null, style: o.style, live: o.shop !== null }} org={o.org}>
        {o.state === "paid" && !o.meeting && <EmptyCart shopId={o.shopId} />}
        <div className={cn(shopWrap, "grid gap-x-14 gap-y-10 pb-16 pt-10 @3xl:grid-cols-[1.35fr_1fr] @3xl:pb-24 @3xl:pt-16")}>
          <div className="min-w-0">
            <h1 className={cn(h.face, "text-balance text-[34px] leading-[1.08] @3xl:text-[46px]", o.style.type === "sign" && "text-[44px] leading-none @3xl:text-[60px]")}>{o.state === "paid" && o.meeting ? "We got your payment" : TITLE[o.state]}</h1>
            {o.state === "pending" && <StillChecking email={o.org.email} />}
            {o.state === "paid" && <p className="mt-4 max-w-[56ch] text-[17.5px] leading-relaxed text-muted-foreground">{o.meeting ? <>The time you picked was given to somebody else before your payment came through, so you don&apos;t have a time yet. {o.org.name} knows.{contact && <> Write to {contact} to pick another time or get your money back.</>}</> : o.receipt ? "Your receipt is on its way by email, with a link back to this page." : "Save this page. It has everything that comes with your order."}</p>}
            {o.state === "left" && (
              <p className="mt-4 max-w-[56ch] text-[17.5px] leading-relaxed text-muted-foreground">
                Nothing was charged, and {o.meeting ? "your time is open to others again" : "what you picked is for sale again"}.{contact && <> If you think you did pay, write to {contact}.</>}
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
            {o.state === "left" && !o.meeting && o.shop && (
              <Link href={`/shop/${o.shop}`} prefetch={false} className={cn(go, "mt-7")}>
                Back to the shop
              </Link>
            )}
            {o.ship && o.state === "paid" && <p className="mt-6 text-[16.5px]">{o.ship.sentAt ? `Sent to ${o.ship.city} on ${formatInTz(o.ship.sentAt, o.org.timezone, "MMMM d")}.` : `We'll send it to your address in ${o.ship.city}.`}</p>}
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
    <section aria-label="Your order" className="self-start rounded-lg bg-surface-2 p-5 @3xl:p-6">
      <h2 className="text-[17px] font-semibold">{o.number ? `Order ${o.number}` : "Your order"}</h2>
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
        {row(o.state === "paid" ? "Total paid" : "Total", money(o.totalCents), true)}
      </dl>
    </section>
  );
}

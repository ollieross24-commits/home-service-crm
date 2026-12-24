import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { HEADLINE } from "@/components/landing/fonts";
import { RichText } from "@/components/learn/rich-text";
import { formatMoney } from "@/lib/money";
import { pageTokens, type PageStyle } from "@/lib/landing-pages";
import { formatPhone } from "@/lib/phone";
import { repeatWords, type Every } from "@/lib/shop";
import { cn } from "@/lib/utils";
import { BuyButtons, CartLink } from "./cart";

export type ShopFaceProps = { title: string; slug: string; intro: string | null; style: PageStyle; live: boolean };
export type SellerFace = { name: string; phone: string | null; logoUrl: string | null };
export type ViewProduct = { id: string; slug: string; name: string; summary: string | null; body: string; imageId: string | null; imageAlt: string; priceCents: number; every: Every | null; payments: number | null; taxBps: number | null; ships: boolean; left: number | null };

export const shopWrap = "mx-auto w-full max-w-[1080px] px-5 @3xl:px-8";
const pic = (id: string) => `/api/page-image/${id}`;
/** Few enough left that somebody deciding would want to know. */
const FEW = 10;

/** Sizes follow the width of the box, not the window, so the editor can show it small. */
export function ShopFrame({ shop, org, shopId, children }: { shop: ShopFaceProps; org: SellerFace; /** Leave out where there's no cart to go to. */ shopId?: string; children: ReactNode }) {
  const face = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {org.logoUrl && <img src={org.logoUrl} alt="" className="size-9 shrink-0 rounded-md bg-white object-contain" />}
      <span className="truncate text-[16px] font-semibold">{org.name}</span>
    </>
  );
  return (
    <div style={pageTokens(shop.style) as CSSProperties} className="@container flex min-h-full flex-col bg-background text-foreground">
      <header className={shop.style.look === "color" ? "bg-[var(--page-accent)] text-[var(--page-on-accent)]" : "border-b border-border"}>
        <div className={cn(shopWrap, "flex items-center justify-between gap-4 py-4")}>
          {shop.live ? (
            <Link href={`/shop/${shop.slug}`} prefetch={false} className="flex min-w-0 items-center gap-3 underline-offset-4 hover:underline">
              {face}
            </Link>
          ) : (
            <p className="flex min-w-0 items-center gap-3">{face}</p>
          )}
          {shopId && <CartLink shopId={shopId} slug={shop.slug} />}
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-border">
        <div className={cn(shopWrap, "flex flex-wrap justify-between gap-x-6 gap-y-2 py-7 text-[14px] text-muted-foreground")}>
          <span>{org.name}</span>
          {org.phone && (
            <a href={`tel:+1${org.phone}`} className="tabular-nums underline-offset-4 hover:underline">
              {formatPhone(org.phone)}
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}

/** The shop, set like a price list: what it is on the left, what it costs in one column on the right. */
export function PriceList({ shop, products, currency }: { shop: ShopFaceProps; products: ViewProduct[]; currency: string }) {
  const h = HEADLINE[shop.style.type];
  const pictures = products.some((p) => p.imageId);
  return (
    <ul className="divide-y divide-border border-y border-border">
      {products.map((p) => (
        <li key={p.id} className={cn("group relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-5 gap-y-3 py-6 @3xl:items-center @3xl:gap-x-10 @3xl:py-8", pictures && "@3xl:grid-cols-[11rem_minmax(0,1fr)_auto]")}>
          {p.imageId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pic(p.imageId)} alt="" loading="lazy" className="aspect-[3/2] w-full rounded-md object-cover @max-3xl:col-span-2" />
          ) : (
            pictures && <span aria-hidden className="hidden @3xl:block" />
          )}
          <div className="min-w-0">
            <h2 className={cn(h.face, "text-balance text-[22px] leading-tight @3xl:text-[26px]", shop.style.type === "sign" && "text-[27px] leading-none @3xl:text-[33px]")}>
              <Link href={`/shop/${shop.slug}/${p.slug}`} prefetch={false} className="underline-offset-4 after:absolute after:inset-0 group-hover:underline">
                {p.name}
              </Link>
            </h2>
            {p.summary && <p className="mt-2 max-w-[56ch] text-[16.5px] leading-relaxed text-muted-foreground">{p.summary}</p>}
          </div>
          <div className="text-right">
            <p className={cn("text-[20px] font-semibold tabular-nums leading-tight @3xl:text-[24px]", p.left === 0 && "text-muted-foreground")}>{formatMoney(p.priceCents, currency)}</p>
            {p.every && <p className="mt-0.5 text-[14.5px] text-muted-foreground">{repeatWords(p)}</p>}
            {p.left === 0 && <p className="mt-1 text-[14.5px] text-muted-foreground">Sold out</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One product. The editor draws the same component. */
export function ProductView({ shop, org, till, product: p, listed, preview }: { shop: ShopFaceProps; org: SellerFace; till: { shopId: string; currency: string; shippingCents: number; terms: string | null }; product: ViewProduct; listed: boolean; preview?: boolean }) {
  const h = HEADLINE[shop.style.type];
  const extra = [p.every ? (p.payments ? `${formatMoney(p.priceCents * p.payments, till.currency)} in all` : "stop any time") : null, p.taxBps ? "plus tax" : null, p.ships ? (till.shippingCents ? `plus ${formatMoney(till.shippingCents, till.currency)} shipping per order` : "free shipping") : null].filter(Boolean).join(", ");
  // With something to show or read, the price and button sit beside it and stay in view.
  const aside = !!(p.imageId || p.body);
  return (
    <ShopFrame shop={shop} org={org} shopId={preview ? undefined : till.shopId}>
      <div className={cn(shopWrap, "grid gap-x-14 gap-y-9 pb-16 pt-8 @3xl:pb-24 @3xl:pt-14", aside ? "@3xl:grid-cols-[1.35fr_1fr]" : "max-w-[640px]")}>
        <div className={cn(aside && "@3xl:sticky @3xl:top-8 @3xl:order-2 @3xl:self-start")}>
          <h1 className={cn(h.face, "text-balance text-[32px] leading-[1.1] @3xl:text-[42px]", shop.style.type === "sign" && "text-[42px] leading-none @3xl:text-[56px]")}>{p.name}</h1>
          {p.summary && <p className="mt-3 text-[17.5px] leading-relaxed text-muted-foreground">{p.summary}</p>}
          <p className="mt-6 text-[30px] font-semibold tabular-nums leading-none">
            {formatMoney(p.priceCents, till.currency)}
            {p.every && <span className="text-[17px] font-normal text-muted-foreground"> {repeatWords(p)}</span>}
          </p>
          {extra && <p className="mt-2 text-[15px] text-muted-foreground first-letter:uppercase">{extra}</p>}
          {p.left !== null && p.left > 0 && p.left <= FEW && <p className="mt-2 text-[15px] font-medium">{p.left} left</p>}
          <div className="mt-6">
            <BuyButtons shopId={till.shopId} slug={shop.slug} product={p} browse={listed} preview={preview} />
          </div>
        </div>
        {(aside || till.terms) && (
          <div className="min-w-0 space-y-8">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.imageId && <img src={pic(p.imageId)} alt={p.imageAlt} className="h-auto max-h-[80dvh] w-full rounded-lg object-cover" />}
            {p.body && <RichText body={p.body} />}
            {till.terms && (
              <section className="border-t border-border pt-6">
                <h2 className="text-[17px] font-semibold">Refunds and delivery</h2>
                <p className="mt-2 max-w-[62ch] whitespace-pre-wrap text-[16px] leading-relaxed text-muted-foreground">{till.terms}</p>
              </section>
            )}
          </div>
        )}
      </div>
    </ShopFrame>
  );
}

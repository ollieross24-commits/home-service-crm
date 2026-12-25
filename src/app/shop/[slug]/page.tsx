import type { Metadata, Viewport } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { HEADLINE } from "@/components/landing/fonts";
import { PriceList, ShopFrame, shopWrap } from "@/components/shop/view";
import { cn } from "@/lib/utils";
import { publicShop } from "@/server/domain/outbound/shop";
import { publicBase } from "@/server/own-address";

type Props = { params: Promise<{ slug: string }> };
const load = cache(publicShop);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const f = await load((await params).slug);
  if (!f) return { title: "Page not found", robots: { index: false } };
  const { title } = f.shop;
  const description = f.shop.intro ?? undefined;
  return { title: { absolute: title }, description, robots: { index: true, follow: true }, alternates: { canonical: `${await publicBase(f.org.id)}/shop/${f.shop.slug}` }, openGraph: { title, description, siteName: f.org.name, type: "website" } };
}

// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default async function ShopPage({ params }: Props) {
  const f = await load((await params).slug);
  if (!f) notFound();
  const { shop, org, till, products } = f;
  const h = HEADLINE[shop.style.type];
  return (
    <div className="[&>div]:min-h-dvh">
      <ShopFrame shop={shop} org={org} shopId={till.shopId}>
        <div className={cn(shopWrap, "pb-16 pt-10 @3xl:pb-24 @3xl:pt-16")}>
          <h1 className={cn(h.face, "text-balance text-[34px] leading-[1.08] @3xl:text-[50px]", shop.style.type === "sign" && "text-[44px] leading-none @3xl:text-[64px]")}>{shop.title}</h1>
          {shop.intro && <p className="mt-4 max-w-[56ch] whitespace-pre-wrap text-[18px] leading-relaxed text-muted-foreground">{shop.intro}</p>}
          <div className="mt-9 @3xl:mt-12">
            <PriceList shop={shop} products={products} currency={till.currency} />
          </div>
          {products.some((p) => p.taxBps) && <p className="mt-4 text-[14.5px] text-muted-foreground">Prices are before tax.</p>}
        </div>
      </ShopFrame>
    </div>
  );
}

import type { Metadata, Viewport } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { ProductView } from "@/components/shop/view";
import { publicProduct } from "@/server/domain/outbound/shop";
import { publicBase } from "@/server/own-address";

type Props = { params: Promise<{ slug: string; product: string }> };
const load = cache(publicProduct);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, product } = await params;
  const f = await load(slug, product);
  if (!f) return { title: "Page not found", robots: { index: false } };
  const { product: p, org, shop } = f;
  const description = p.summary ?? undefined;
  const base = await publicBase(org.id);
  return {
    title: { absolute: `${p.name} | ${org.name}` },
    description,
    // One that isn't listed in the shop is only for people who were sent the link.
    robots: { index: f.listed, follow: f.listed },
    alternates: { canonical: `${base}/shop/${shop.slug}/${p.slug}` },
    openGraph: { title: p.name, description, siteName: org.name, type: "website", images: p.imageId ? [`${base}/api/page-image/${p.imageId}`] : undefined },
  };
}

// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default async function ProductPage({ params }: Props) {
  const { slug, product } = await params;
  const f = await load(slug, product);
  if (!f) notFound();
  const { product: p, org, shop, till, listed } = f;
  const base = await publicBase(org.id);
  const amount = (cents: number) => (cents / 100).toFixed(2);
  const about = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    ...(p.summary ? { description: p.summary } : {}),
    ...(p.imageId ? { image: `${base}/api/page-image/${p.imageId}` } : {}),
    // A price without "every month" next to it would mislead somebody in a search result.
    ...(p.every ? {} : { offers: { ...(p.choices.length > 1 ? { "@type": "AggregateOffer", lowPrice: amount(p.priceCents), highPrice: amount(Math.max(...p.choices.map((c) => c.priceCents))), offerCount: p.choices.length } : { "@type": "Offer", price: amount(p.priceCents) }), priceCurrency: till.currency.toUpperCase(), availability: `https://schema.org/${p.left === 0 ? "OutOfStock" : "InStock"}`, url: `${base}/shop/${shop.slug}/${p.slug}`, seller: { "@type": "Organization", name: org.name } } }),
  };
  return (
    <div className="[&>div]:min-h-dvh">
      {/* A product's own words can't close this tag, because every "<" in them is written as a code. */}
      {listed && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(about).replaceAll("<", "\\u003c") }} />}
      <ProductView shop={shop} org={org} till={till} product={p} listed={listed} />
    </div>
  );
}

import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { HEADLINE } from "@/components/landing/fonts";
import { CartPage } from "@/components/shop/cart-page";
import { ShopFrame, shopWrap } from "@/components/shop/view";
import { cn } from "@/lib/utils";
import { cartProducts } from "@/server/domain/outbound/shop";

export const metadata: Metadata = { title: "Your order", robots: { index: false, follow: false } };
// Unlike the app, a public page can be zoomed.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default async function Cart({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // The cart is in the visitor's browser, so the page itself starts without products.
  const f = await cartProducts(slug, []);
  if (!f) notFound();
  const { shop, org, till } = f;
  const h = HEADLINE[shop.style.type];
  return (
    <div className="[&>div]:min-h-dvh">
      <ShopFrame shop={shop} org={org}>
        <div className={cn(shopWrap, "pb-16 pt-10 @3xl:pb-24 @3xl:pt-14")}>
          <h1 className={cn(h.face, "mb-8 text-[32px] leading-[1.1] @3xl:text-[42px]", shop.style.type === "sign" && "text-[42px] leading-none @3xl:text-[56px]")}>Your order</h1>
          <CartPage slug={shop.slug} till={till} orgName={org.name} browse={shop.live} />
        </div>
      </ShopFrame>
    </div>
  );
}

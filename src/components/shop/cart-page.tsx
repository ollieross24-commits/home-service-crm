"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { cartAction } from "@/app/shop/actions";
import { Button } from "@/components/ui/button";
import { markPaying, useCart } from "./cart";
import { picked } from "@/lib/shop-options";
import { OrderForm, type FormProduct, type FormTill } from "./order-form";

const never = () => () => {};

/** What's in the cart, looked up fresh, with the form to pay for it. */
export function CartPage({ slug, till, orgName, browse }: { slug: string; till: FormTill; orgName: string; /** Whether there's a shop to go back to. */ browse: boolean }) {
  const { items, save } = useCart(till.shopId);
  const ready = useSyncExternalStore(never, () => true, () => false);
  const [products, setProducts] = useState<FormProduct[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const ids = [...new Set(items.map((i) => i.id))].sort().join(",");

  const look = useCallback(async () => {
    const r = await cartAction(slug, ids.split(",").filter(Boolean));
    if (r.ok) {
      setProducts(r.data as FormProduct[]);
      setFailed(null);
    } else setFailed(r.message ?? "Your cart didn't load.");
  }, [slug, ids]);
  useEffect(() => {
    let on = true;
    if (ids) queueMicrotask(() => on && void look());
    return () => {
      on = false;
    };
  }, [ids, look]);

  const back = browse ? (
    <Link href={`/shop/${slug}`} prefetch={false} className="font-medium underline underline-offset-4">
      See what&apos;s for sale
    </Link>
  ) : null;
  if (!ready || (items.length > 0 && !products && !failed)) return <p role="status" className="py-10 text-[16px] text-muted-foreground">Getting your cart</p>;
  if (!items.length) return <p className="py-10 text-[17px]">There&apos;s nothing in your cart. {back}</p>;
  if (!products)
    return (
      <div className="space-y-4 py-10">
        <p className="text-[17px]">{failed}</p>
        <Button variant="secondary" size="lg" onClick={() => void look()}>
          Try again
        </Button>
      </div>
    );
  const gone = items.filter((i) => !products.some((p) => p.id === i.id && picked(p, i.choice)));
  if (gone.length === items.length) return <p className="py-10 text-[17px]">What you picked isn&apos;t for sale any more. {back}</p>;
  return (
    <>
      {gone.length > 0 && <p className="mb-6 text-[15.5px] text-muted-foreground">Something you picked isn&apos;t for sale any more, so it&apos;s not in this order.</p>}
      <OrderForm till={till} products={products} items={items} onItems={save} onStale={look} onLeave={() => markPaying(till.shopId)} orgName={orgName} back={`/shop/${slug}/cart`} uid="cart" wide />
    </>
  );
}

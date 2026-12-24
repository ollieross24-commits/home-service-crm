"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_EACH, MAX_LINES, readCart, type CartItem, type Every } from "@/lib/shop";

const key = (shopId: string) => `shop:${shopId}`;
const CHANGED = "shop-cart";
const watch = (tell: () => void) => {
  window.addEventListener(CHANGED, tell);
  window.addEventListener("storage", tell);
  return () => {
    window.removeEventListener(CHANGED, tell);
    window.removeEventListener("storage", tell);
  };
};
const stored = (shopId: string) => {
  try {
    return window.localStorage.getItem(key(shopId));
  } catch {
    return null;
  }
};

/** The cart lives in the visitor's own browser. Nothing is sent anywhere until they press the button to pay. */
export function useCart(shopId: string) {
  const raw = useSyncExternalStore(watch, () => stored(shopId), () => null);
  const items = useMemo(() => readCart(raw), [raw]);
  const save = (next: CartItem[]) => {
    try {
      if (next.length) window.localStorage.setItem(key(shopId), JSON.stringify(next));
      else window.localStorage.removeItem(key(shopId));
    } catch {
      // A browser that keeps nothing can still buy one thing at a time from a landing page.
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return { items, save };
}
const add = (items: CartItem[], id: string, quantity: number, max: number, repeats: boolean): CartItem[] => {
  // Only one monthly or yearly thing fits in an order, so a new one takes the place of the last.
  if (repeats) return [...items.filter((i) => !i.repeats && i.id !== id), { id, quantity: 1, repeats: true as const }].slice(-MAX_LINES);
  const had = items.find((i) => i.id === id)?.quantity ?? 0;
  const n = Math.min(max, had + quantity);
  return had ? items.map((i) => (i.id === id ? { id, quantity: n } : i)) : [...items, { id, quantity: n }].slice(-MAX_LINES);
};

export function CartLink({ shopId, slug }: { shopId: string; slug: string }) {
  const { items } = useCart(shopId);
  const n = items.reduce((s, i) => s + i.quantity, 0);
  return (
    <Link href={`/shop/${slug}/cart`} prefetch={false} className="shrink-0 py-2 text-[15.5px] font-medium tabular-nums underline-offset-4 hover:underline">
      Cart{n > 0 ? ` (${n})` : ""}
    </Link>
  );
}

/** Remembers, for this tab only, that this cart is being paid for. */
export function markPaying(shopId: string) {
  try {
    window.sessionStorage.setItem(`${key(shopId)}:paying`, "1");
  } catch {
    // Then the cart just stays full.
  }
}
/** Takes away what was just paid for. Opening an old order later leaves a new cart alone. */
export function EmptyCart({ shopId }: { shopId: string }) {
  useEffect(() => {
    try {
      if (!window.sessionStorage.getItem(`${key(shopId)}:paying`)) return;
      window.sessionStorage.removeItem(`${key(shopId)}:paying`);
      window.localStorage.removeItem(key(shopId));
      window.dispatchEvent(new Event(CHANGED));
    } catch {
      // Nothing was kept, so there's nothing to take away.
    }
  }, [shopId]);
  return null;
}

export function Stepper({ value, max, onChange, label, disabled }: { value: number; max: number; onChange: (n: number) => void; label: string; disabled?: boolean }) {
  const b = "grid size-11 place-items-center text-foreground hover:bg-surface-2 disabled:opacity-40 [&_svg]:size-4";
  return (
    <div role="group" aria-label={label} className="inline-flex items-center rounded-md border border-border-strong bg-surface">
      <button type="button" aria-label="One less" disabled={disabled || value <= 1} onClick={() => onChange(value - 1)} className={`${b} rounded-l-md`}>
        <Minus aria-hidden />
      </button>
      <span aria-live="polite" className="min-w-8 text-center text-[16px] tabular-nums">
        {value}
      </span>
      <button type="button" aria-label="One more" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} className={`${b} rounded-r-md`}>
        <Plus aria-hidden />
      </button>
    </div>
  );
}

/** Buy it now, or keep looking around. */
export function BuyButtons({ shopId, slug, product, browse, preview }: { shopId: string; slug: string; product: { id: string; name: string; every: Every | null; left: number | null }; /** Whether there's a shop to go back to. */ browse: boolean; preview?: boolean }) {
  const router = useRouter();
  const { items, save } = useCart(shopId);
  const [n, setN] = useState(1);
  const [added, setAdded] = useState(false);
  const max = Math.min(MAX_EACH, product.left ?? MAX_EACH);
  if (max < 1) return <p className="text-[17px] font-semibold">Sold out</p>;
  const put = () => !preview && save(add(items, product.id, n, max, !!product.every));
  return (
    <div className="space-y-4">
      {!product.every && <Stepper value={n} max={max} onChange={setN} label={`How many of ${product.name}`} />}
      <div className="flex flex-wrap gap-2.5">
        <Button size="lg" className="h-12 min-w-36 flex-1 text-[16px]" onClick={() => { put(); if (!preview) router.push(`/shop/${slug}/cart`); }}>
          Buy now
        </Button>
        {browse && (
          <Button size="lg" variant="secondary" className="h-12 min-w-36 flex-1 text-[16px]" onClick={() => { put(); setAdded(true); setN(1); }}>
            Add to cart
          </Button>
        )}
      </div>
      <p role="status" className="min-h-6 text-[15px]">
        {added && (
          <>
            It&apos;s in your cart.{" "}
            <Link href={`/shop/${slug}/cart`} prefetch={false} className="font-medium underline underline-offset-4">
              Go to your cart
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

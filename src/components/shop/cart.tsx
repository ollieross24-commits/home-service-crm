"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { MAX_EACH, MAX_LINES, readCart, repeatWords, type CartItem, type Every } from "@/lib/shop";
import { firstChoice, itemKey, type Option, type ShownChoice } from "@/lib/shop-options";
import { ChoicePicker } from "./choices";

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
const add = (items: CartItem[], what: Pick<CartItem, "id" | "choice">, quantity: number, max: number, repeats: boolean): CartItem[] => {
  const key = itemKey(what);
  // Only one monthly or yearly thing fits in an order, so a new one takes the place of the last.
  if (repeats) return [...items.filter((i) => !i.repeats && itemKey(i) !== key), { ...what, quantity: 1, repeats: true as const }].slice(-MAX_LINES);
  const had = items.find((i) => itemKey(i) === key)?.quantity ?? 0;
  const n = Math.min(max, had + quantity);
  return had ? items.map((i) => (itemKey(i) === key ? { ...what, quantity: n } : i)) : [...items, { ...what, quantity: n }].slice(-MAX_LINES);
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

/** Few enough left that somebody deciding would want to know. */
const FEW = 10;
type Buyable = { id: string; name: string; priceCents: number; every: Every | null; payments: number | null; taxBps: number | null; ships: boolean; left: number | null; options: Option[]; choices: ShownChoice[] };

/** What it costs, which one they want, and the button: buy it now, or keep looking around. */
export function ProductBuy({ till, slug, product: p, browse, preview }: { till: { shopId: string; currency: string; shippingCents: number }; slug: string; product: Buyable; /** Whether there's a shop to go back to. */ browse: boolean; preview?: boolean }) {
  const router = useRouter();
  const { items, save } = useCart(till.shopId);
  const [want, setWant] = useState(1);
  const [added, setAdded] = useState(false);
  const [choice, setChoice] = useState<string | undefined>(undefined);
  // Falls back to the first one when what they picked is gone after a refresh.
  const now = p.choices.find((c) => c.id === choice) ?? firstChoice(p);
  const { priceCents, left } = now ?? p;
  const money = (n: number) => formatMoney(n, till.currency);
  const extra = [p.every ? (p.payments ? `${money(priceCents * p.payments)} in all` : "stop any time") : null, p.taxBps ? "plus tax" : null, p.ships ? (till.shippingCents ? `plus ${money(till.shippingCents)} shipping per order` : "free shipping") : null].filter(Boolean).join(", ");
  const max = Math.min(MAX_EACH, left ?? MAX_EACH);
  const n = Math.max(1, Math.min(want, max));
  const put = () => !preview && save(add(items, { id: p.id, ...(now ? { choice: now.id } : {}) }, n, max, !!p.every));
  return (
    <>
      <p className="mt-6 text-[30px] font-semibold tabular-nums leading-none">
        {money(priceCents)}
        {p.every && <span className="text-[17px] font-normal text-muted-foreground"> {repeatWords(p)}</span>}
      </p>
      {extra && <p className="mt-2 text-[15px] text-muted-foreground first-letter:uppercase">{extra}</p>}
      {left !== null && left > 0 && left <= FEW && <p className="mt-2 text-[15px] font-medium">{left} left</p>}
      <div className="mt-6 space-y-6">
        {now && <ChoicePicker product={p} value={now.id} currency={till.currency} onChange={(id) => { setChoice(id); setAdded(false); }} />}
        {max < 1 ? (
          <p role="status" className="text-[17px] font-semibold">Sold out</p>
        ) : (
          <div className="space-y-4">
            {!p.every && <Stepper value={n} max={max} onChange={setWant} label={`How many of ${p.name}`} />}
            <div className="flex flex-wrap gap-2.5">
              <Button size="lg" className="h-12 min-w-36 flex-1 text-[16px]" onClick={() => { put(); if (!preview) router.push(`/shop/${slug}/cart`); }}>
                Buy now
              </Button>
              {browse && (
                <Button size="lg" variant="secondary" className="h-12 min-w-36 flex-1 text-[16px]" onClick={() => { put(); setAdded(true); setWant(1); }}>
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
        )}
      </div>
    </>
  );
}

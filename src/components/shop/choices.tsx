"use client";
import { useId } from "react";
import { formatMoney } from "@/lib/money";
import { pricesDiffer, switchTo, type Option, type ShownChoice } from "@/lib/shop-options";
import { cn } from "@/lib/utils";

type Kinds = { name: string; options: Option[]; choices: ShownChoice[] };

/**
 * Picks a size, a color or a package. When there's one thing to pick and it changes the price, it's a short price list.
 * Otherwise every value is a button, and one that's sold out can still be pressed to see that it is.
 */
export function ChoicePicker({ product: p, value, onChange, currency }: { product: Kinds; value: string; onChange: (id: string) => void; currency: string }) {
  const uid = useId();
  const now = p.choices.find((c) => c.id === value) ?? p.choices[0];
  if (!now) return null;
  const list = p.options.length === 1 && pricesDiffer(p);
  const box = "relative cursor-pointer border-border-strong bg-surface hover:bg-surface-2 has-[:checked]:z-10 has-[:checked]:border-foreground has-[:checked]:ring-1 has-[:checked]:ring-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foreground";
  return (
    <div className="space-y-4">
      {p.options.map((o, i) => (
        <fieldset key={o.name} className="min-w-0">
          <legend className="mb-2 text-[15px] font-medium">{o.name}</legend>
          <div className={list ? "[&>label:first-child]:rounded-t-md [&>label:last-child]:rounded-b-md [&>label+label]:-mt-px" : "flex flex-wrap gap-2"}>
            {o.values.map((v, x) => {
              const c = switchTo(p.choices, now, i, v);
              const out = c.left === 0;
              return (
                <label key={x} className={cn(box, "border", list ? "flex min-h-12 items-center justify-between gap-4 px-4 py-2.5 text-[16px]" : "grid min-h-11 min-w-11 place-items-center rounded-md px-3.5 py-2 text-center text-[15.5px]", out && "text-muted-foreground")}>
                  <input type="radio" name={`${uid}-${i}`} value={v} checked={now.values[i] === v} onChange={() => onChange(c.id)} className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0" />
                  <span className={cn("min-w-0 [overflow-wrap:anywhere]", out && !list && "line-through")}>{v}</span>
                  {list ? <span className="shrink-0 tabular-nums">{out ? "Sold out" : formatMoney(c.priceCents, currency)}</span> : out && <span className="sr-only">, sold out</span>}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

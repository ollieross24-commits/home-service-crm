"use client";
import { useRef } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { MAX_CHOICES, MAX_OPTIONS, MAX_VALUES, MAX_WORD, addOption, addValue, combos, dropOption, dropValue, type DraftChoice, type DraftKinds } from "@/lib/shop-options";
import { cn } from "@/lib/utils";

const LIKE = [{ name: "Size", value: "Small" }, { name: "Color", value: "Black" }, { name: "Material", value: "Cotton" }];

/** Sizes, colors, packages: what buyers can pick, and what each combination costs. */
export function ProductOptions({ value: d, onChange, price, stock, currency }: { value: DraftKinds; onChange: (d: DraftKinds) => void; /** What new rows start with when there's nothing to copy from. */ price: string; stock: string; currency: string }) {
  const box = useRef<HTMLDivElement>(null);
  const start = { price, stock };
  // How many combinations there'd be with one more value for an option.
  const room = (i: number) => combos(d.options.map((o, x) => (x === i ? { values: [...o.values, ""] } : o))).length <= MAX_CHOICES;
  const focus = (id: string) => requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>(`#${id}`)?.focus());
  const more = (i: number) => {
    if (d.options[i].values.length >= MAX_VALUES || !room(i)) return;
    onChange(addValue(d, i, "", start));
    focus(`po-${i}-${d.options[i].values.length}`);
  };
  const another = () => {
    onChange(addOption(d, { name: "", values: ["", ""] }, start));
    focus(`po-${d.options.length}-name`);
  };
  const rename = (i: number, v: number, text: string) => onChange({ ...d, options: d.options.map((o, x) => (x === i ? { ...o, values: o.values.map((y, z) => (z === v ? text : y)) } : o)) });
  const row = (id: string, p: Partial<DraftChoice>) => onChange({ ...d, choices: d.choices.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const nameOf = (c: DraftChoice) => c.at.map((v, i) => d.options[i]?.values[v]?.trim() || "…").join(", ");
  const canAdd = d.options.length < MAX_OPTIONS && d.choices.length * 2 <= MAX_CHOICES;

  if (!d.options.length)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px]">
          Comes in sizes, colors or packages?
          <span className="block text-[12.5px] text-muted-foreground">Each one can have its own price and stock.</span>
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={another}>
          <Plus /> Add an option
        </Button>
      </div>
    );
  return (
    <div ref={box} className="space-y-5">
      {d.options.map((o, i) => (
        <fieldset key={i} className="min-w-0 space-y-3">
          <legend className="sr-only">Option {i + 1}</legend>
          <div className="flex items-end gap-2">
            <Field label="What they pick" htmlFor={`po-${i}-name`} className="min-w-0 flex-1">
              <Input id={`po-${i}-name`} value={o.name} maxLength={MAX_WORD} placeholder={LIKE[i].name} onChange={(e) => onChange({ ...d, options: d.options.map((y, x) => (x === i ? { ...y, name: e.target.value } : y)) })} />
            </Field>
            <Button type="button" variant="ghost" onClick={() => onChange(dropOption(d, i))} aria-label={`Remove the option ${o.name.trim() || i + 1}`}>
              Remove
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {o.values.map((v, x) => (
              <div key={x} className="relative w-full sm:w-44">
                <Input id={`po-${i}-${x}`} aria-label={`${o.name.trim() || "Option"}, choice ${x + 1}`} value={v} maxLength={MAX_WORD} placeholder={x === 0 ? LIKE[i].value : undefined} className={cn(o.values.length > 1 && "pr-9")} onChange={(e) => rename(i, x, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    if (x + 1 < o.values.length) focus(`po-${i}-${x + 1}`);
                    else if (v.trim()) more(i);
                  }}
                />
                {o.values.length > 1 && (
                  <button type="button" onClick={() => onChange(dropValue(d, i, x))} aria-label={`Remove ${v.trim() || `choice ${x + 1}`}`} className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-r-md text-muted-foreground hover:text-foreground [&_svg]:size-3.5">
                    <X aria-hidden />
                  </button>
                )}
              </div>
            ))}
            {o.values.length < MAX_VALUES && room(i) && (
              <Button type="button" variant="ghost" onClick={() => more(i)}>
                <Plus /> Add one
              </Button>
            )}
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {canAdd && (
          <Button type="button" variant="secondary" size="sm" onClick={another}>
            <Plus /> Add another option
          </Button>
        )}
        {new Set(d.choices.map((c) => c.price.trim())).size > 1 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...d, choices: d.choices.map((c) => ({ ...c, price: d.choices[0].price })) })}>
            Use the first price for all
          </Button>
        )}
      </div>
      <table className="w-full text-[13.5px]">
        <caption className="sr-only">Price and stock of each choice</caption>
        <thead>
          <tr className="border-b border-border text-left text-[12.5px] text-muted-foreground">
            <th scope="col" className="py-2 pr-3 font-medium">Choice</th>
            <th scope="col" className="w-24 py-2 pr-2 font-medium sm:w-28 sm:pr-3">Price ({currency.toUpperCase()})</th>
            <th scope="col" className="w-16 py-2 pr-2 font-medium sm:w-24 sm:pr-3">In stock</th>
            <th scope="col" className="w-12 py-2 text-center font-medium">Sell it</th>
          </tr>
        </thead>
        <tbody>
          {d.choices.map((c) => (
            <tr key={c.id} className="border-b border-border last:border-0">
              <th scope="row" className={cn("py-2 pr-3 text-left font-normal [overflow-wrap:anywhere]", !c.on && "text-muted-foreground")}>{nameOf(c)}</th>
              <td className="py-1.5 pr-2 sm:pr-3">
                <Input inputMode="decimal" aria-label={`Price of ${nameOf(c)}`} value={c.price} maxLength={12} onChange={(e) => row(c.id, { price: e.target.value })} className="tabular-nums" />
              </td>
              <td className="py-1.5 pr-2 sm:pr-3">
                <Input inputMode="numeric" aria-label={`How many you have of ${nameOf(c)}`} value={c.stock} maxLength={7} onChange={(e) => row(c.id, { stock: e.target.value })} className="tabular-nums" />
              </td>
              <td className="py-1.5 text-center">
                <Checkbox checked={c.on} aria-label={`Sell ${nameOf(c)}`} onCheckedChange={(on) => row(c.id, { on: on === true })} className="align-middle" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[12.5px] text-muted-foreground">An empty stock means no limit.</p>
    </div>
  );
}

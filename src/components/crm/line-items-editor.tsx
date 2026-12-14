"use client";
import { useMemo, useState } from "react";
import { TAX_RATE_BPS } from "@/lib/tax";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { computeTotals, formatMoney, parseMoneyToCents, centsToInput } from "@/lib/money";
import { cn } from "@/lib/utils";

export type EditorService = { id: string; name: string; description: string | null; defaultPriceCents: number; defaultDurationMinutes: number; taxRateBps: number | null; color: string | null };

export type EditorItem = {
  key: string;
  serviceId: string | null;
  name: string;
  description: string;
  quantity: string;
  price: string;
  taxRateBps: number | null;
  durationMinutes: number | null;
  optional: boolean;
  selected: boolean;
};

export type EditorDiscount = { type: "none" | "amount" | "percent"; value: string };

let k = 0;
export const newKey = () => `i${Date.now()}${k++}`;

export function itemFromService(s: EditorService): EditorItem {
  return {
    key: newKey(),
    serviceId: s.id,
    name: s.name,
    description: s.description ?? "",
    quantity: "1",
    price: centsToInput(s.defaultPriceCents),
    taxRateBps: s.taxRateBps,
    durationMinutes: s.defaultDurationMinutes,
    optional: false,
    selected: true,
  };
}

export function toPayloadItems(items: EditorItem[]) {
  return items.map((i) => ({
    serviceId: i.serviceId,
    name: i.name,
    description: i.description || null,
    quantity: Number(i.quantity) || 0,
    unitPriceCents: parseMoneyToCents(i.price) ?? 0,
    taxRateBps: i.taxRateBps,
    durationMinutes: i.durationMinutes,
    optional: i.optional,
    selected: i.optional ? i.selected : true,
  }));
}

export function toPayloadDiscount(d: EditorDiscount) {
  return { type: d.type, value: Number(d.value) || 0 };
}

export function LineItemsEditor({
  items,
  onChange,
  services,
  discount,
  onDiscountChange,
  defaultTaxBps,
  allowOptional = true,
  showDiscount = true,
  errors,
}: {
  items: EditorItem[];
  onChange: (items: EditorItem[]) => void;
  services: EditorService[];
  discount: EditorDiscount;
  onDiscountChange: (d: EditorDiscount) => void;
  defaultTaxBps: number | null;
  allowOptional?: boolean;
  /** Off where the discount is set somewhere else, so there is only one place to set it. */
  showDiscount?: boolean;
  errors?: Record<string, string[] | undefined>;
}) {
  const totals = useMemo(() => {
    const d = discount.type === "amount" ? { type: "amount" as const, cents: Math.round((Number(discount.value) || 0) * 100) } : discount.type === "percent" ? { type: "percent" as const, bps: Math.round((Number(discount.value) || 0) * 100) } : null;
    return computeTotals(
      items.map((i) => ({ quantity: Number(i.quantity) || 0, unitPriceCents: parseMoneyToCents(i.price) ?? 0, taxRateBps: i.taxRateBps, included: !i.optional || i.selected })),
      d,
    );
  }, [items, discount]);

  const update = (key: string, patch: Partial<EditorItem>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  // One tax switch for the whole document: every line gets 15% or nothing. Imported lines carry a 0% rate, which is
  // no tax, so the switch starts off for them rather than claiming 15% it isn't adding.
  const [taxOn, setTaxOn] = useState(() => (items.length ? items.some((i) => (i.taxRateBps ?? 0) > 0) : defaultTaxBps !== null));
  const lineTax = taxOn ? TAX_RATE_BPS : null;
  const setTax = (on: boolean) => {
    setTaxOn(on);
    onChange(items.map((i) => ({ ...i, taxRateBps: on ? TAX_RATE_BPS : null })));
  };
  const duration = items.filter((i) => !i.optional || i.selected).reduce((s, i) => s + (i.durationMinutes ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="hidden grid-cols-[1fr_80px_110px_110px_36px] gap-2 px-1 text-[12px] font-medium text-muted-foreground md:grid">
        <span>Service</span>
        <span>Qty</span>
        <span>Price</span>
        <span className="text-right">Amount</span>
        <span />
      </div>
      {items.map((it, idx) => {
        const err = (f: string) => errors?.[`items.${idx}.${f}`]?.[0];
        return (
          <div key={it.key} className={cn("rounded-md border border-border bg-surface p-2.5", it.optional && !it.selected && "bg-surface-2/50")}>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_80px_110px_110px_36px] md:items-start">
              <div className="col-span-2 flex items-start gap-1.5 md:col-span-1">
                <GripVertical className="mt-2.5 hidden size-4 text-subtle-foreground md:block" aria-hidden />
                <div className="flex-1 space-y-1.5">
                  <Input value={it.name} onChange={(e) => update(it.key, { name: e.target.value })} placeholder="Service name" aria-label={`Item ${idx + 1} name`} aria-invalid={!!err("name")} />
                  <Input value={it.description} onChange={(e) => update(it.key, { description: e.target.value })} placeholder="Description (optional)" className="h-8 text-[13px]" aria-label={`Item ${idx + 1} description`} />
                </div>
              </div>
              <Input inputMode="decimal" value={it.quantity} onChange={(e) => update(it.key, { quantity: e.target.value })} aria-label={`Item ${idx + 1} quantity`} aria-invalid={!!err("quantity")} />
              <div className="relative">
                <span className="pointer-events-none absolute left-2.5 top-2 text-muted-foreground">$</span>
                <Input inputMode="decimal" value={it.price} onChange={(e) => update(it.key, { price: e.target.value })} className="pl-6" aria-label={`Item ${idx + 1} price`} />
              </div>
              <p className="flex h-9 items-center justify-end tabular text-[14px] font-medium">{formatMoney(totals.lineTotals[idx])}</p>
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${idx + 1}`} onClick={() => onChange(items.filter((x) => x.key !== it.key))}>
                <Trash2 />
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-0 text-[12.5px] text-muted-foreground md:pl-6">
              <label className="flex items-center gap-1.5">
                Minutes
                <Input
                  type="number"
                  min={0}
                  step={15}
                  value={it.durationMinutes ?? ""}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (e.target.value === "") update(it.key, { durationMinutes: null });
                    else if (Number.isFinite(n) && n >= 0) update(it.key, { durationMinutes: n });
                  }}
                  className="h-7 w-20 text-[12.5px]"
                  aria-label={`Item ${idx + 1} minutes`}
                />
              </label>
              {allowOptional && (
                <label className="flex items-center gap-1.5">
                  <Checkbox checked={it.optional} onCheckedChange={(v) => update(it.key, { optional: v === true, selected: v === true ? false : true })} />
                  Optional add-on (customer chooses)
                </label>
              )}
              {it.optional && <span className="rounded bg-info-soft px-1.5 text-info">Not included in total unless chosen</span>}
            </div>
          </div>
        );
      })}
      {errors?.items && <p className="text-[12.5px] text-danger">{errors.items[0]}</p>}
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label="Add a service from the price book"
          className="w-auto min-w-56"
          value=""
          onChange={(e) => {
            const s = services.find((x) => x.id === e.target.value);
            if (s) onChange([...items, { ...itemFromService(s), taxRateBps: lineTax }]);
          }}
        >
          <option value="">+ Add from price book…</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} {s.defaultPriceCents ? `· ${formatMoney(s.defaultPriceCents)}` : ""}
            </option>
          ))}
        </Select>
        <Button
          type="button"
          variant="secondary"
          onClick={() => onChange([...items, { key: newKey(), serviceId: null, name: "", description: "", quantity: "1", price: "", taxRateBps: lineTax, durationMinutes: 60, optional: false, selected: true }])}
        >
          <Plus /> Custom item
        </Button>
      </div>

      <div className="ml-auto w-full max-w-xs space-y-1.5 border-t border-border pt-3 text-[13.5px]">
        <Row label="Subtotal" value={formatMoney(totals.subtotalCents)} />
        {showDiscount && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Discount</span>
              <Select value={discount.type} onChange={(e) => onDiscountChange({ ...discount, type: e.target.value as EditorDiscount["type"] })} className="h-7 w-20 text-[12.5px]" aria-label="Discount type">
                <option value="none">None</option>
                <option value="amount">$</option>
                <option value="percent">%</option>
              </Select>
              {discount.type !== "none" && <Input inputMode="decimal" value={discount.value} onChange={(e) => onDiscountChange({ ...discount, value: e.target.value })} className="h-7 w-20 text-[12.5px]" aria-label="Discount value" />}
            </div>
            <span className="tabular">{totals.discountCents ? `−${formatMoney(totals.discountCents)}` : formatMoney(0)}</span>
          </div>
        )}
        <label className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-muted-foreground">
            <Checkbox checked={taxOn} onCheckedChange={(v) => setTax(v === true)} aria-label="Add 15% tax" /> Add 15% tax
          </span>
          <span className="tabular">{formatMoney(totals.taxCents)}</span>
        </label>
        <Row label="Total" value={formatMoney(totals.totalCents)} strong />
        {duration > 0 && <p className="pt-1 text-right text-[12px] text-subtle-foreground">Estimated time: {Math.floor(duration / 60)}h {duration % 60 ? `${duration % 60}m` : ""}</p>}
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between", strong && "border-t border-border pt-1.5 text-[15px] font-semibold")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

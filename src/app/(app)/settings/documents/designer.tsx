"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { EstimateDocument } from "@/components/crm/estimate-document";
import { InvoiceDocument } from "@/components/crm/invoice-document";
import type { DocOrg } from "@/components/crm/doc-parts";
import { BeforeAfter } from "@/components/crm/before-after";
import { BA_LAYOUTS, DEFAULT_BA_LAYOUT, SAMPLE_BA } from "@/lib/before-after";
import { DEFAULT_ACCENT, DOC_LAYOUTS, resolveDocStyle, type DocStyle } from "@/lib/doc-style";
import { cn } from "@/lib/utils";
import { saveDocumentStyleAction } from "./actions";

const SWATCHES = ["#0f766e", "#1d4ed8", "#4338ca", "#7c3aed", "#be123c", "#c2410c", "#a16207", "#15803d", "#334155", "#111827"];

const SAMPLE_ITEMS = [
  { id: "1", name: "House wash", description: "Soft wash of siding, soffits and fascia", quantity: 1, unitPriceCents: 32_000, lineTotalCents: 32_000, optional: false, selected: false, taxRateBps: 1500 },
  { id: "2", name: "Window cleaning", description: "Outside glass and screens", quantity: 18, unitPriceCents: 800, lineTotalCents: 14_400, optional: false, selected: false, taxRateBps: 1500 },
  { id: "3", name: "Gutter clean-out", description: null, quantity: 1, unitPriceCents: 12_500, lineTotalCents: 12_500, optional: true, selected: true, taxRateBps: 1500 },
];

/** Pick how invoices and estimates look, with a live preview of each. */
export function DocumentDesigner({
  initial,
  brandColor,
  generalTerms,
  org,
  paymentInstructions,
  canEdit,
}: {
  initial: DocStyle;
  brandColor: string | null;
  generalTerms: string;
  org: DocOrg;
  paymentInstructions: string | null;
  canEdit: boolean;
}) {
  const [d, setD] = useState<DocStyle>({ showUnitPrice: true, showQuantity: true, showTaxNumber: true, ...initial });
  const [preview, setPreview] = useState<"invoice" | "estimate">("invoice");
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const set = (patch: Partial<DocStyle>) => {
    setD((x) => ({ ...x, ...patch }));
    setDirty(true);
  };
  const s = useMemo(() => resolveDocStyle(d, brandColor), [d, brandColor]);
  const save = () =>
    start(async () => {
      const r = await saveDocumentStyleAction({
        layout: s.layout,
        accent: d.accent ?? "",
        font: s.font,
        invoiceTitle: d.invoiceTitle ?? "",
        estimateTitle: d.estimateTitle ?? "",
        showUnitPrice: s.showUnitPrice,
        showQuantity: s.showQuantity,
        showTaxNumber: s.showTaxNumber,
        beforeAfter: d.beforeAfter ?? "",
        photosOnInvoices: d.photosOnInvoices ?? false,
        thankYou: d.thankYou ?? "",
        footer: d.footer ?? "",
        invoiceTerms: d.invoiceTerms ?? "",
        estimateTerms: d.estimateTerms ?? "",
      });
      if (r.ok) {
        toast.success("Saved. Every invoice and estimate uses this look now.");
        setDirty(false);
      } else toast.error(r.message ?? "Couldn't save");
    });

  const subtotal = 32_000 + 14_400 + (preview === "estimate" ? 12_500 : 0);
  const tax = Math.round(subtotal * 0.15);
  return (
    <div className="grid gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
      <div className="space-y-5">
        <Card>
          <CardHeader title="Look" description="Applies to every invoice and estimate, on screen, in email links and when printed." />
          <CardBody className="space-y-4">
            <fieldset>
              <legend className="text-[13px] font-medium">Layout</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {DOC_LAYOUTS.map((l) => (
                  <button
                    key={l.key}
                    type="button"
                    disabled={!canEdit}
                    aria-pressed={s.layout === l.key}
                    onClick={() => set({ layout: l.key })}
                    className={cn("rounded-lg border p-2.5 text-left transition-colors", s.layout === l.key ? "border-primary bg-primary-soft/40" : "border-border hover:bg-surface-2")}
                  >
                    <LayoutThumb layout={l.key} accent={s.accent} />
                    <span className="mt-1.5 block text-[13px] font-medium">{l.name}</span>
                    <span className="block text-[11.5px] text-muted-foreground">{l.about}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-[13px] font-medium">Colour</legend>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {[...(brandColor && !SWATCHES.includes(brandColor.toLowerCase()) ? [brandColor.toLowerCase()] : []), ...SWATCHES].map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={!canEdit}
                    aria-label={`Use ${c}`}
                    aria-pressed={s.accent === c}
                    onClick={() => set({ accent: c })}
                    className={cn("size-8 rounded-full border-2 transition-transform active:scale-95", s.accent === c ? "border-foreground" : "border-transparent")}
                    style={{ background: c }}
                  />
                ))}
                <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                  <input type="color" value={s.accent} disabled={!canEdit} onChange={(e) => set({ accent: e.target.value })} className="size-8 cursor-pointer rounded-full border border-border bg-transparent" aria-label="Pick any colour" />
                  Any colour
                </label>
              </div>
              {d.accent && d.accent !== (brandColor ?? DEFAULT_ACCENT) && canEdit && (
                <button type="button" className="mt-1.5 text-[12.5px] text-primary hover:underline" onClick={() => set({ accent: null })}>
                  Use my brand colour
                </button>
              )}
            </fieldset>
            <fieldset>
              <legend className="text-[13px] font-medium">Font</legend>
              <div className="mt-2 flex rounded-lg border border-border p-0.5">
                {(["sans", "serif"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    disabled={!canEdit}
                    aria-pressed={s.font === f}
                    onClick={() => set({ font: f })}
                    className={cn("h-9 flex-1 rounded-md text-[13.5px] font-medium", f === "serif" && "font-serif", s.font === f ? "bg-foreground text-background" : "text-muted-foreground hover:bg-surface-2")}
                  >
                    {f === "sans" ? "Clean" : "Classic serif"}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="space-y-2">
              <Toggle label="Show quantity" checked={s.showQuantity} onChange={(v) => set({ showQuantity: v })} disabled={!canEdit} />
              <Toggle label="Show unit price" checked={s.showUnitPrice} onChange={(v) => set({ showUnitPrice: v })} disabled={!canEdit} />
              <Toggle label="Show GST/HST number" checked={s.showTaxNumber} onChange={(v) => set({ showTaxNumber: v })} disabled={!canEdit} />
            </div>
            {!org.logoUrl && (
              <p className="text-[12.5px] text-muted-foreground">
                Add your logo in{" "}
                <Link href="/settings" className="text-primary hover:underline">
                  Company
                </Link>{" "}
                to put it at the top.
              </p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Before & after photos" description="How a job's before and after photos look to your customer. Add the photos on the job." />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {BA_LAYOUTS.map((l) => {
                const on = (d.beforeAfter ?? DEFAULT_BA_LAYOUT) === l.key;
                return (
                  <button
                    key={l.key}
                    type="button"
                    disabled={!canEdit}
                    aria-pressed={on}
                    onClick={() => set({ beforeAfter: l.key })}
                    className={cn("rounded-lg border p-2 text-left transition-colors", on ? "border-primary bg-primary-soft/40" : "border-border hover:bg-surface-2")}
                  >
                    <span className="pointer-events-none block origin-top-left">
                      <BeforeAfter layout={l.key} pairs={[SAMPLE_BA]} />
                    </span>
                    <span className="mt-1.5 block text-[13px] font-medium">{l.name}</span>
                    <span className="block text-[11.5px] text-muted-foreground">{l.about}</span>
                  </button>
                );
              })}
            </div>
            <Toggle label="Put them on every invoice (you can change it on each one)" checked={d.photosOnInvoices ?? false} onChange={(v) => set({ photosOnInvoices: v })} disabled={!canEdit} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Wording" />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <TextIn label="Invoice title" value={d.invoiceTitle ?? ""} placeholder="Invoice" onChange={(v) => set({ invoiceTitle: v })} disabled={!canEdit} />
              <TextIn label="Estimate title" value={d.estimateTitle ?? ""} placeholder="Estimate" onChange={(v) => set({ estimateTitle: v })} disabled={!canEdit} />
            </div>
            <TextIn label="Thank-you line" value={d.thankYou ?? ""} placeholder="Thanks for choosing us!" onChange={(v) => set({ thankYou: v })} disabled={!canEdit} />
            <AreaIn label="Footer" hint="Small print at the bottom: licence, insurance, business number." value={d.footer ?? ""} onChange={(v) => set({ footer: v })} disabled={!canEdit} rows={2} />
            <AreaIn label="Default invoice terms" hint={generalTerms ? "Blank uses your general terms from Scheduling & billing." : "e.g. Payment due within 14 days."} value={d.invoiceTerms ?? ""} onChange={(v) => set({ invoiceTerms: v })} disabled={!canEdit} rows={3} />
            <AreaIn label="Default estimate terms" hint="Used on new estimates. You can still change them on each one." value={d.estimateTerms ?? ""} onChange={(v) => set({ estimateTerms: v })} disabled={!canEdit} rows={3} />
          </CardBody>
        </Card>

        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            {dirty && <span className="text-[12.5px] text-muted-foreground">Not saved yet</span>}
            <Button onClick={save} loading={pending} disabled={!dirty}>
              Save
            </Button>
          </div>
        )}
      </div>

      <div className="min-w-0 space-y-3 xl:sticky xl:top-20 xl:self-start">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Preview</h2>
          <div className="flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label="Preview">
            {(["invoice", "estimate"] as const).map((x) => (
              <button
                key={x}
                type="button"
                role="radio"
                aria-checked={preview === x}
                onClick={() => setPreview(x)}
                className={cn("h-8 rounded-md px-3 text-[13px] font-medium", preview === x ? "bg-foreground text-background" : "text-muted-foreground hover:bg-surface-2")}
              >
                {x === "invoice" ? s.invoiceTitle : s.estimateTitle}
              </button>
            ))}
          </div>
        </div>
        {preview === "invoice" ? (
          <InvoiceDocument
            org={org}
            number={1042}
            status="sent"
            issued="June 3, 2027"
            due="June 17, 2027"
            customer={{ name: "Jordan Smith", email: "jordan@example.com" }}
            address="12 Elm Street, Charlottetown, PE"
            items={SAMPLE_ITEMS.filter((i) => !i.optional)}
            totals={{ subtotalCents: subtotal, discountCents: 0, taxCents: tax, totalCents: subtotal + tax, paidCents: 0, refundedCents: 0, tipCents: 0, taxLabel: "HST 15%" }}
            notes={null}
            terms={d.invoiceTerms || generalTerms || null}
            paymentInstructions={paymentInstructions}
            beforeAfter={d.photosOnInvoices ? { layout: d.beforeAfter ?? DEFAULT_BA_LAYOUT, pairs: [SAMPLE_BA] } : null}
            style={s}
          />
        ) : (
          <EstimateDocument
            org={org}
            number={1031}
            title="Spring clean"
            date="June 3, 2027"
            validUntil="July 3, 2027"
            recipient={{ name: "Jordan Smith", email: "jordan@example.com" }}
            address="12 Elm Street, Charlottetown, PE"
            items={SAMPLE_ITEMS}
            totals={{ subtotalCents: subtotal, discountCents: 0, taxCents: tax, totalCents: subtotal + tax, taxLabel: "HST 15%" }}
            message="Thanks for having us out. Here's everything we talked about."
            terms={d.estimateTerms || generalTerms || null}
            style={s}
          />
        )}
        <p className="text-[12px] text-muted-foreground">Sample customer and prices.</p>
      </div>
    </div>
  );
}

function LayoutThumb({ layout, accent }: { layout: string; accent: string }) {
  return (
    <span className={cn("block h-14 overflow-hidden rounded border border-border bg-white", layout === "bold" && "border-t-4")} style={layout === "bold" ? { borderTopColor: accent } : undefined} aria-hidden>
      {layout === "modern" ? (
        <span className="block h-4" style={{ background: accent }} />
      ) : (
        <span className="flex justify-between px-1.5 pt-1.5">
          <span className="h-1.5 w-6 rounded-sm" style={{ background: layout === "minimal" ? "#9ca3af" : accent }} />
          <span className={cn("rounded-sm bg-[#d1d5db]", layout === "bold" ? "h-2.5 w-8" : "h-1.5 w-5")} style={layout === "bold" ? { background: accent } : undefined} />
        </span>
      )}
      <span className="mx-1.5 mt-2 block h-0.5" style={{ background: layout === "minimal" ? "#e5e7eb" : accent }} />
      <span className="mx-1.5 mt-1 block h-0.5 w-3/4 bg-[#e5e7eb]" />
      <span className="mx-1.5 mt-1 block h-0.5 w-2/3 bg-[#e5e7eb]" />
    </span>
  );
}

function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-[13.5px]">
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </label>
  );
}

function TextIn({ label, value, onChange, placeholder, disabled }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean }) {
  return (
    <label className="block text-[12.5px] text-muted-foreground">
      {label}
      <Input value={value} placeholder={placeholder} maxLength={200} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="mt-1" />
    </label>
  );
}

function AreaIn({ label, hint, value, onChange, rows, disabled }: { label: string; hint?: string; value: string; onChange: (v: string) => void; rows: number; disabled?: boolean }) {
  return (
    <label className="block text-[12.5px] text-muted-foreground">
      {label}
      <Textarea value={value} rows={rows} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="mt-1" />
      {hint && <span className="mt-1 block text-[12px]">{hint}</span>}
    </label>
  );
}

/**
 * How a business's invoices and estimates look. Every field is optional; blanks fall back to the defaults below,
 * so a business that never opens the settings still sends clean, professional documents.
 */
export type DocStyle = {
  /** Overall layout. */
  layout?: "classic" | "modern" | "bold" | "minimal";
  /** Colour for headings, rules and the header band. Defaults to the business's brand colour. */
  accent?: string | null;
  font?: "sans" | "serif";
  /** What the documents are called, e.g. "Tax invoice", "Quote" or "Proposal". */
  invoiceTitle?: string | null;
  estimateTitle?: string | null;
  /** Show each line's quantity and unit price, or only the line total. */
  showUnitPrice?: boolean;
  showQuantity?: boolean;
  showTaxNumber?: boolean;
  /** A thank-you line under the totals. */
  thankYou?: string | null;
  /** Small print at the very bottom, e.g. licence and insurance numbers. */
  footer?: string | null;
  /** Which before and after look the customer sees, on their job page and (when switched on) on invoices. */
  beforeAfter?: import("@/lib/before-after").BaLayout | null;
  /** Put the job's before and after photos on every invoice unless an invoice says otherwise. */
  photosOnInvoices?: boolean;
  /** Default terms for new documents (the business's general terms are used when blank). */
  invoiceTerms?: string | null;
  estimateTerms?: string | null;
};

export const DOC_LAYOUTS: { key: NonNullable<DocStyle["layout"]>; name: string; about: string }[] = [
  { key: "classic", name: "Classic", about: "Logo left, details right, clean lines" },
  { key: "modern", name: "Modern", about: "A band of your colour across the top" },
  { key: "bold", name: "Bold", about: "Large title and a strong colour edge" },
  { key: "minimal", name: "Minimal", about: "Lots of white space, no boxes" },
];

export const DEFAULT_ACCENT = "#0f766e";

export type ResolvedDocStyle = Required<Pick<DocStyle, "layout" | "font" | "showUnitPrice" | "showQuantity" | "showTaxNumber">> & {
  accent: string;
  /** Text colour that reads on the accent (for the Modern header band). */
  onAccent: string;
  invoiceTitle: string;
  estimateTitle: string;
  thankYou: string | null;
  footer: string | null;
};

const HEX = /^#([0-9a-f]{6})$/i;

/** White or near-black, whichever has more contrast on the colour. */
export function textOn(hex: string) {
  const m = HEX.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? "#ffffff" : "#111827";
}

export function resolveDocStyle(s: DocStyle | null | undefined, brandColor?: string | null): ResolvedDocStyle {
  const accent = (s?.accent && HEX.test(s.accent) ? s.accent : brandColor && HEX.test(brandColor) ? brandColor : DEFAULT_ACCENT).toLowerCase();
  return {
    layout: s?.layout ?? "classic",
    font: s?.font ?? "sans",
    showUnitPrice: s?.showUnitPrice ?? true,
    showQuantity: s?.showQuantity ?? true,
    showTaxNumber: s?.showTaxNumber ?? true,
    accent,
    onAccent: textOn(accent),
    invoiceTitle: s?.invoiceTitle?.trim() || "Invoice",
    estimateTitle: s?.estimateTitle?.trim() || "Estimate",
    thankYou: s?.thankYou?.trim() || null,
    footer: s?.footer?.trim() || null,
  };
}

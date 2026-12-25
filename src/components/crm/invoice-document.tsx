import { formatMoney } from "@/lib/money";
import { resolveDocStyle, type ResolvedDocStyle } from "@/lib/doc-style";
import { BeforeAfter, type BaUrls } from "./before-after";
import type { BaLayout } from "@/lib/before-after";
import { DocBody, DocFooter, DocFrame, DocHeader, DocItems, DocLabel, DocSection, DocTotals, type DocLine, type DocOrg } from "./doc-parts";
import { formatDay } from "@/lib/dates";

export function InvoiceDocument({
  org,
  number,
  status,
  issued,
  due,
  customer,
  address,
  items,
  totals,
  notes,
  terms,
  paymentInstructions,
  beforeAfter,
  style,
}: {
  org: DocOrg;
  number: number;
  status: string;
  issued: string | null;
  due: string | null;
  customer: { name: string; email: string | null };
  address: string | null;
  items: DocLine[];
  totals: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number; paidCents: number; refundedCents: number; tipCents: number; taxLabel?: string };
  notes: string | null;
  terms: string | null;
  paymentInstructions?: string | null;
  /** The job's before and after photos, in the look chosen for this invoice. */
  beforeAfter?: { layout: BaLayout; pairs: BaUrls[] } | null;
  style?: ResolvedDocStyle;
}) {
  const s = style ?? resolveDocStyle(null);
  const balance = totals.totalCents - totals.paidCents;
  const open = status !== "paid" && status !== "void";
  const rows = [
    { label: "Subtotal", value: formatMoney(totals.subtotalCents) },
    ...(totals.discountCents > 0 ? [{ label: "Discount", value: `−${formatMoney(totals.discountCents)}` }] : []),
    ...(totals.taxCents > 0 ? [{ label: totals.taxLabel ?? "Tax", value: formatMoney(totals.taxCents) }] : []),
  ];
  const after = [
    ...(totals.paidCents > 0 ? [{ label: "Paid", value: `−${formatMoney(totals.paidCents)}` }] : []),
    ...(totals.tipCents > 0 ? [{ label: "Tips received", value: formatMoney(totals.tipCents) }] : []),
    ...(totals.refundedCents > 0 ? [{ label: "Refunded", value: formatMoney(totals.refundedCents) }] : []),
  ];
  return (
    <DocFrame s={s}>
      <DocHeader
        s={s}
        org={org}
        title={status === "void" ? `Void ${s.invoiceTitle.toLowerCase()}` : s.invoiceTitle}
        number={number}
        meta={[issued ? `Issued ${issued}` : null, due && open ? `Due ${formatDay(due)}` : null, status === "paid" ? "Paid in full" : null].filter((x): x is string => !!x)}
      />
      <DocBody>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div>
            <DocLabel s={s}>Bill to</DocLabel>
            <p className="mt-1 font-semibold">{customer.name}</p>
            {address && <p className="text-small text-[#4b5563]">{address}</p>}
            {customer.email && <p className="text-small text-[#4b5563]">{customer.email}</p>}
          </div>
          {open && balance > 0 && (
            <div className="sm:text-right">
              <DocLabel s={s}>Amount due</DocLabel>
              <p className="mt-1 text-figure font-semibold tabular">{formatMoney(balance)}</p>
              {due && <p className="text-small text-[#4b5563]">by {due}</p>}
            </div>
          )}
        </div>
        <DocItems s={s} items={items} />
        <DocTotals
          s={s}
          rows={rows}
          total={{ label: "Total", value: formatMoney(totals.totalCents) }}
          due={status !== "void" && (after.length > 0 || open) ? { label: "Balance due", value: formatMoney(Math.max(0, balance)) } : null}
        />
        {after.length > 0 && (
          <div className="ml-auto mt-2 w-full max-w-xs space-y-1 text-small">
            {after.map((r) => (
              <div key={r.label} className="flex justify-between text-[#6b7280]">
                <span>{r.label}</span>
                <span className="tabular">{r.value}</span>
              </div>
            ))}
          </div>
        )}
        {notes && <p className="mt-6 whitespace-pre-wrap text-body">{notes}</p>}
        {beforeAfter && beforeAfter.pairs.length > 0 && (
          <section className="mt-6 border-t border-[#e5e7eb] pt-4">
            <DocLabel s={s}>Before &amp; after</DocLabel>
            <BeforeAfter pairs={beforeAfter.pairs} layout={beforeAfter.layout} className="mt-2" />
          </section>
        )}
        {paymentInstructions && balance > 0 && status !== "void" && (
          <DocSection s={s} title="How to pay" boxed>
            {paymentInstructions}
          </DocSection>
        )}
        {terms && (
          <DocSection s={s} title="Terms">
            {terms}
          </DocSection>
        )}
        <DocFooter s={s} />
      </DocBody>
    </DocFrame>
  );
}

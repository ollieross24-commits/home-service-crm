import { formatMoney } from "@/lib/money";
import { resolveDocStyle, type ResolvedDocStyle } from "@/lib/doc-style";
import { cn } from "@/lib/utils";
import { DocBody, DocFooter, DocFrame, DocHeader, DocItems, DocLabel, DocSection, DocTotals, type DocOrg } from "./doc-parts";
import { formatDay } from "@/lib/dates";

export type DocItem = { id: string; name: string; description: string | null; quantity: number; unitPriceCents: number; lineTotalCents: number; optional: boolean; selected: boolean; taxRateBps: number | null };

export function EstimateDocument({
  org,
  number,
  title,
  date,
  validUntil,
  recipient,
  address,
  items,
  totals,
  message,
  terms,
  renderOptional,
  style,
}: {
  org: DocOrg;
  number: number;
  title: string | null;
  date: string;
  validUntil: string | null;
  recipient: { name: string; email: string | null } | null;
  address: string | null;
  items: DocItem[];
  totals: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number; taxLabel?: string };
  message: string | null;
  terms: string | null;
  renderOptional?: (item: DocItem) => React.ReactNode;
  style?: ResolvedDocStyle;
}) {
  const s = style ?? resolveDocStyle(null);
  const required = items.filter((i) => !i.optional);
  const optional = items.filter((i) => i.optional);
  return (
    <DocFrame s={s}>
      <DocHeader s={s} org={org} title={s.estimateTitle} number={number} meta={[date, validUntil ? `Valid until ${formatDay(validUntil)}` : null].filter((x): x is string => !!x)} />
      <DocBody>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div>
            <DocLabel s={s}>Prepared for</DocLabel>
            <p className="mt-1 font-semibold">{recipient?.name}</p>
            {address && <p className="text-small text-[#4b5563]">{address}</p>}
            {recipient?.email && <p className="text-small text-[#4b5563]">{recipient.email}</p>}
          </div>
          {title && (
            <div className="sm:text-right">
              <DocLabel s={s}>Project</DocLabel>
              <p className="mt-1 font-semibold">{title}</p>
            </div>
          )}
        </div>
        {message && <p className="mt-6 whitespace-pre-wrap rounded-lg bg-[#f6f7f9] p-3.5 text-body">{message}</p>}
        <DocItems s={s} items={required} first="Service" />
        {optional.length > 0 && (
          <div className="mt-6">
            <DocLabel s={s}>Optional add-ons</DocLabel>
            <ul className="mt-2 space-y-2">
              {optional.map((i) => (
                <li
                  key={i.id}
                  className={cn("flex items-start justify-between gap-3 rounded-lg border border-dashed border-[#d1d5db] p-3 text-body", i.selected && "border-solid border-[var(--doc-accent)] bg-[color-mix(in_srgb,var(--doc-accent)_7%,white)]")}
                >
                  <div className="flex items-start gap-2.5">
                    {renderOptional?.(i)}
                    <div>
                      <p className="font-medium">{i.name}</p>
                      {i.description && <p className="text-small text-[#6b7280]">{i.description}</p>}
                    </div>
                  </div>
                  <span className="tabular">{formatMoney(i.lineTotalCents)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <DocTotals
          s={s}
          rows={[
            { label: "Subtotal", value: formatMoney(totals.subtotalCents) },
            ...(totals.discountCents > 0 ? [{ label: "Discount", value: `−${formatMoney(totals.discountCents)}` }] : []),
            ...(totals.taxCents > 0 ? [{ label: totals.taxLabel ?? "Tax", value: formatMoney(totals.taxCents) }] : []),
          ]}
          total={{ label: "Total", value: formatMoney(totals.totalCents) }}
        />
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

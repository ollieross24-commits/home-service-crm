import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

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
}: {
  org: { name: string; phone: string | null; email: string | null; website: string | null; logoUrl: string | null; taxNumber: string | null; addressLine1?: string | null; city?: string | null };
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
}) {
  const required = items.filter((i) => !i.optional);
  const optional = items.filter((i) => i.optional);
  return (
    <div className="rounded-lg border border-border bg-surface p-5 shadow-sm sm:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row">
        <div>
          {org.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={org.logoUrl} alt={org.name} className="mb-2 h-12 w-auto object-contain" />
          ) : (
            <p className="text-[18px] font-bold">{org.name}</p>
          )}
          <p className="text-[13px] text-muted-foreground">{[org.addressLine1, org.city].filter(Boolean).join(", ")}</p>
          <p className="text-[13px] text-muted-foreground">{[org.phone, org.email].filter(Boolean).join(" · ")}</p>
          {org.taxNumber && <p className="text-[12px] text-subtle-foreground">Tax # {org.taxNumber}</p>}
        </div>
        <div className="sm:text-right">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-primary">Estimate</p>
          <p className="text-[20px] font-semibold">#{number}</p>
          <p className="text-[13px] text-muted-foreground">{date}</p>
          {validUntil && <p className="text-[13px] text-muted-foreground">Valid until {validUntil}</p>}
        </div>
      </div>
      <div className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
        <div>
          <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Prepared for</p>
          <p className="mt-1 font-medium">{recipient?.name}</p>
          {address && <p className="text-[13.5px] text-muted-foreground">{address}</p>}
        </div>
        {title && (
          <div className="sm:text-right">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Project</p>
            <p className="mt-1 font-medium">{title}</p>
          </div>
        )}
      </div>
      {message && <p className="mt-5 whitespace-pre-wrap rounded-md bg-surface-2 p-3 text-[14px]">{message}</p>}
      <table className="mt-6 w-full text-[14px]">
        <thead>
          <tr className="border-b border-border text-left text-[12px] uppercase tracking-wide text-muted-foreground">
            <th className="py-2 font-medium">Service</th>
            <th className="w-16 py-2 text-right font-medium">Qty</th>
            <th className="w-28 py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {required.map((i) => (
            <tr key={i.id} className="border-b border-border/60 align-top">
              <td className="py-3">
                <p className="font-medium">{i.name}</p>
                {i.description && <p className="text-[13px] text-muted-foreground">{i.description}</p>}
              </td>
              <td className="py-3 text-right tabular">{i.quantity}</td>
              <td className="py-3 text-right tabular">{formatMoney(i.lineTotalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {optional.length > 0 && (
        <div className="mt-5">
          <p className="text-[13px] font-semibold">Optional add-ons</p>
          <ul className="mt-2 space-y-2">
            {optional.map((i) => (
              <li key={i.id} className={cn("flex items-start justify-between gap-3 rounded-md border border-dashed border-border-strong p-3", i.selected && "border-solid border-primary bg-primary-soft/40")}>
                <div className="flex items-start gap-2.5">
                  {renderOptional?.(i)}
                  <div>
                    <p className="font-medium">{i.name}</p>
                    {i.description && <p className="text-[13px] text-muted-foreground">{i.description}</p>}
                  </div>
                </div>
                <span className="tabular">{formatMoney(i.lineTotalCents)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="ml-auto mt-5 w-full max-w-xs space-y-1 text-[14px]">
        <Line label="Subtotal" value={formatMoney(totals.subtotalCents)} />
        {totals.discountCents > 0 && <Line label="Discount" value={`−${formatMoney(totals.discountCents)}`} />}
        {totals.taxCents > 0 && <Line label={totals.taxLabel ?? "Tax (15%)"} value={formatMoney(totals.taxCents)} />}
        <div className="flex justify-between border-t border-border pt-2 text-[17px] font-semibold">
          <span>Total</span>
          <span className="tabular">{formatMoney(totals.totalCents)}</span>
        </div>
      </div>
      {terms && (
        <div className="mt-6 border-t border-border pt-4">
          <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Terms</p>
          <p className="mt-1 whitespace-pre-wrap text-[13px] text-muted-foreground">{terms}</p>
        </div>
      )}
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

import { formatMoney } from "@/lib/money";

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
}: {
  org: { name: string; phone: string | null; email: string | null; logoUrl: string | null; taxNumber: string | null; addressLine1: string | null; city: string | null };
  number: number;
  status: string;
  issued: string | null;
  due: string | null;
  customer: { name: string; email: string | null };
  address: string | null;
  items: { id: string; name: string; description: string | null; quantity: number; lineTotalCents: number }[];
  totals: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number; paidCents: number; refundedCents: number; tipCents: number };
  notes: string | null;
  terms: string | null;
  paymentInstructions?: string | null;
}) {
  const balance = totals.totalCents - totals.paidCents;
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
          <p className="text-[12px] font-semibold uppercase tracking-wider text-primary">{status === "void" ? "Void invoice" : "Invoice"}</p>
          <p className="text-[20px] font-semibold">#{number}</p>
          {issued && <p className="text-[13px] text-muted-foreground">Issued {issued}</p>}
          {due && status !== "paid" && status !== "void" && <p className="text-[13px] text-muted-foreground">Due {due}</p>}
        </div>
      </div>
      <div className="mt-6 border-t border-border pt-5">
        <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Bill to</p>
        <p className="mt-1 font-medium">{customer.name}</p>
        {address && <p className="text-[13.5px] text-muted-foreground">{address}</p>}
      </div>
      <table className="mt-6 w-full text-[14px]">
        <thead>
          <tr className="border-b border-border text-left text-[12px] uppercase tracking-wide text-muted-foreground">
            <th className="py-2 font-medium">Description</th>
            <th className="w-16 py-2 text-right font-medium">Qty</th>
            <th className="w-28 py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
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
      <div className="ml-auto mt-5 w-full max-w-xs space-y-1 text-[14px]">
        <L label="Subtotal" v={formatMoney(totals.subtotalCents)} />
        {totals.discountCents > 0 && <L label="Discount" v={`−${formatMoney(totals.discountCents)}`} />}
        {totals.taxCents > 0 && <L label="Tax (15%)" v={formatMoney(totals.taxCents)} />}
        <div className="flex justify-between border-t border-border pt-2 text-[16px] font-semibold">
          <span>Total</span>
          <span className="tabular">{formatMoney(totals.totalCents)}</span>
        </div>
        {totals.paidCents > 0 && <L label="Paid" v={`−${formatMoney(totals.paidCents)}`} />}
        {totals.tipCents > 0 && <L label="Tips received (thank you!)" v={formatMoney(totals.tipCents)} />}
        {totals.refundedCents > 0 && <L label="Refunded" v={formatMoney(totals.refundedCents)} />}
        {status !== "void" && (
          <div className="flex justify-between rounded-md bg-surface-2 px-2 py-1.5 text-[15px] font-semibold">
            <span>Balance due</span>
            <span className="tabular">{formatMoney(Math.max(0, balance))}</span>
          </div>
        )}
      </div>
      {notes && <p className="mt-5 whitespace-pre-wrap text-[13.5px]">{notes}</p>}
      {paymentInstructions && balance > 0 && status !== "void" && (
        <div className="mt-5 rounded-md border border-border p-3 text-[13.5px]">
          <p className="font-medium">Other ways to pay</p>
          <p className="whitespace-pre-wrap text-muted-foreground">{paymentInstructions}</p>
        </div>
      )}
      {terms && (
        <div className="mt-6 border-t border-border pt-4">
          <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Terms</p>
          <p className="mt-1 whitespace-pre-wrap text-[13px] text-muted-foreground">{terms}</p>
        </div>
      )}
    </div>
  );
}

function L({ label, v }: { label: string; v: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular">{v}</span>
    </div>
  );
}

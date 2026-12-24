import { Alert } from "@/components/ui/misc";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";

export type BookingPrice = { itemsCents: number; taxCents: number; totalCents: number; currency: string; terms: string | null; /** Cards can be taken right now. */ open: boolean };

export function PriceLine({ price, className }: { price: BookingPrice | null; className?: string }) {
  if (!price) return null;
  return (
    <p className={className}>
      <span className="text-[20px] font-semibold tabular-nums">{formatMoney(price.itemsCents, price.currency)}</span>
      {price.taxCents > 0 && <span className="ml-1.5 text-[15px] text-muted-foreground">plus tax</span>}
    </p>
  );
}

/** Said in place of the times when a page has a price and nobody can pay it. */
export function CantPay({ org }: { org: { name: string; phone: string | null } }) {
  return (
    <Alert title="This can't be booked online right now">
      {org.phone ? (
        <>
          Call {org.name} at <a href={`tel:${org.phone}`} className="underline underline-offset-4">{formatPhone(org.phone)}</a> to book it.
        </>
      ) : (
        `Get in touch with ${org.name} to book it.`
      )}
    </Alert>
  );
}

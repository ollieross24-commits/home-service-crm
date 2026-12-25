import type { Metadata } from "next";
import { startOfMonth, subMonths, endOfMonth, format } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { listPayouts, listSites } from "@/server/domain/vending";
import { PageHeader } from "@/components/ui/misc";
import { todayIso, formatDayRange } from "@/lib/dates";
import { PayoutsView } from "./payouts-view";

export const metadata: Metadata = { title: "Host payouts" };

function lastMonth(today: string) {
  const d = subMonths(new Date(`${today}T12:00:00`), 1);
  return { start: format(startOfMonth(d), "yyyy-MM-dd"), end: format(endOfMonth(d), "yyyy-MM-dd") };
}

export default async function PayoutsPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const actor = await requirePagePermission("vending.payouts");
  const sp = await searchParams;
  const [rows, sites] = await Promise.all([listPayouts(actor), listSites(actor)]);
  const today = todayIso(actor.timezone);
  return (
    <>
      <PageHeader title="Host payouts" description="Work out what each host earned from the sales recorded at their location, then record the payment. Paid payouts go to the books as host commissions." />
      <PayoutsView
        today={today}
        defaults={{ ...lastMonth(today), siteId: sp.site ?? "" }}
        sites={sites.filter((s) => s.s.commissionType !== "none").map((s) => ({ id: s.s.id, name: s.s.name }))}
        rows={rows.map(({ p, site, hostName }) => ({ id: p.id, site, hostName, period: formatDayRange(p.periodStart, p.periodEnd), salesCents: p.grossCents - p.taxCents, feesCents: p.feesCents, productCostCents: p.productCostCents, amountCents: p.amountCents, status: p.status, paidOn: p.paidOn, method: p.method, commissionType: p.commissionType, commissionBps: p.commissionBps }))}
      />
    </>
  );
}

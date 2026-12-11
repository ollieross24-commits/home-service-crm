import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { referralReport } from "@/server/domain/referrals";
import { PageHeader } from "@/components/ui/misc";
import { ReferralsView } from "./referrals-view";

export const metadata: Metadata = { title: "Referrals" };

export default async function ReferralsPage() {
  const actor = await requirePagePermission("customers.view");
  const r = await referralReport(actor);
  return (
    <>
      <PageHeader title="Referrals" description="Customers who send you neighbours. Turn it on, pick a thank-you, and see who is owed one." />
      <ReferralsView
        enabled={r.enabled}
        reward={r.reward}
        totals={r.totals}
        canSettings={can(actor, "settings.manage")}
        canMark={can(actor, "customers.edit")}
        referrers={r.referrers.map((x) => ({
          id: x.id,
          name: x.name,
          waiting: x.waiting.map((w) => ({ id: w.leadId, name: w.name, at: w.at.toISOString() })),
          customers: x.customers.map((c) => ({ id: c.id, name: c.name, at: c.at.toISOString(), won: c.won, rewarded: c.rewardedAt !== null })),
        }))}
      />
    </>
  );
}

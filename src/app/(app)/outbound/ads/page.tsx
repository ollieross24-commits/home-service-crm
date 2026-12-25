import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { UrlSelect } from "@/components/ui/search-input";
import { REPORT_DAYS, readDays } from "@/lib/outbound-reports";
import { adResults, maySetUpForAll } from "@/server/domain/outbound";
import { requireOutboundPage } from "../gate";
import { AdsView } from "./ads-view";

export const metadata: Metadata = { title: "Ad results" };

export default async function AdsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const [sp, actor] = await Promise.all([searchParams, requireOutboundPage("leads.view")]);
  const days = readDays(sp.days);
  const r = await adResults(actor, days);
  return (
    <>
      <PageHeader
        title="Ad results"
        description="What people did after they tapped an ad. Send it back to Google and Meta, and they look for more people like your clients."
        actions={
          <Suspense>
            <UrlSelect param="days" label="Days" options={REPORT_DAYS.map((d) => ({ value: d === 30 ? "" : String(d), label: d === 365 ? "Last 12 months" : `Last ${d} days` }))} />
          </Suspense>
        }
      />
      <AdsView {...r} lastAt={r.lastAt?.toISOString() ?? null} tz={actor.timezone} currency={actor.currency} canSetUp={maySetUpForAll(actor)} />
    </>
  );
}

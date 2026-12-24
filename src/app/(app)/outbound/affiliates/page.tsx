import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { affiliatesOverview } from "@/server/domain/affiliates";
import { canSellAccounts } from "@/server/domain/clients";
import { requireOutboundPage } from "../gate";
import { AffiliatesView } from "./affiliates-view";

export const metadata: Metadata = { title: "Affiliates" };

export default async function AffiliatesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireOutboundPage("leads.view");
  if (!(await canSellAccounts(actor))) notFound();
  const { tab } = await searchParams;
  const d = await affiliatesOverview(actor);
  return (
    <AffiliatesView
      tab={tab === "payouts" || tab === "program" ? tab : "people"}
      tz={actor.timezone}
      program={d.program}
      choices={d.choices}
      people={d.people.map((p) => ({ ...p, createdAt: p.createdAt.toISOString(), payToChangedAt: p.payToChangedAt?.toISOString() ?? null }))}
      totals={{ due: d.dueCents, held: d.heldCents, paid: d.paidCents }}
      payouts={d.payouts}
      stripeError={d.stripeError}
    />
  );
}

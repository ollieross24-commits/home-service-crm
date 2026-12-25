import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { activeAffiliates, referrersOf } from "@/server/domain/affiliates";
import { clientsOverview, canSellAccounts } from "@/server/domain/clients";
import { requireOutboundPage } from "../gate";
import { ClientsView } from "./clients-view";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string }> }) {
  const actor = await requireOutboundPage("leads.view");
  if (!(await canSellAccounts(actor))) notFound();
  const sp = await searchParams;
  const [d, affiliates, senders] = await Promise.all([clientsOverview(actor), activeAffiliates(actor), referrersOf(actor)]);
  return (
    <ClientsView
      key={sp.from ?? ""}
      tab={sp.tab === "plans" || sp.tab === "templates" ? sp.tab : "accounts"}
      fromProspect={d.wonProspects.find((p) => p.id === sp.from)?.id ?? null}
      tz={actor.timezone}
      {...d}
      affiliates={affiliates}
      accounts={d.accounts.map((a) => ({ ...a, sentBy: senders.get(a.id) ?? null, trialEndsAt: a.trialEndsAt?.toISOString() ?? null, lastSeen: a.lastSeen?.toISOString() ?? null }))}
      templates={d.templates.map((t) => ({ id: t.id, name: t.name, description: t.description, sourceOrgId: t.sourceOrgId, holds: t.holds, updatedAt: t.updatedAt.toISOString() }))}
      plans={d.plans.map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, priceCents: p.priceCents, setupCents: p.setupCents, trialDays: p.trialDays, maxPeople: p.maxPeople, includes: p.includes, templateId: p.templateId, selfServe: p.selfServe, clients: p.clients, joinUrl: p.joinUrl }))}
    />
  );
}

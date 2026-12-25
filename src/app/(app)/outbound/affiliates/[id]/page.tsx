import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { affiliateDetail } from "@/server/domain/affiliates";
import { canSellAccounts } from "@/server/domain/clients";
import { DomainError } from "@/server/domain/_core/errors";
import { requireOutboundPage } from "../../gate";
import { AffiliateView } from "./affiliate-view";

export const metadata: Metadata = { title: "Affiliate" };

export default async function AffiliatePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireOutboundPage("leads.view");
  if (!(await canSellAccounts(actor))) notFound();
  const d = await affiliateDetail(actor, (await params).id).catch((e) => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") return null;
    throw e;
  });
  if (!d) notFound();
  const { affiliate: a } = d;
  return (
    <AffiliateView
      tz={actor.timezone}
      agency={actor.organizationName}
      a={{ id: a.id, name: a.name, company: a.company, email: a.email, phone: a.phone, code: a.code, terms: a.terms, payTo: a.payTo, payToChangedAt: a.payToChangedAt?.toISOString() ?? null, note: a.note, pitch: a.pitch, status: a.status, approvedAt: a.approvedAt?.toISOString() ?? null }}
      programTerms={d.programTerms}
      dealText={d.dealText}
      portalUrl={d.portalUrl}
      links={d.links}
      totals={d.totals}
      visits={d.visits}
      people={d.people.map((p) => ({ ...p, at: p.at.toISOString() }))}
      commissions={d.commissions.map((c) => ({ ...c, earnedAt: c.earnedAt.toISOString(), availableAt: c.availableAt.toISOString() }))}
      payouts={d.payouts.map((o) => ({ id: o.id, cents: o.cents, paidOn: o.paidOn, method: o.method, reference: o.reference }))}
    />
  );
}

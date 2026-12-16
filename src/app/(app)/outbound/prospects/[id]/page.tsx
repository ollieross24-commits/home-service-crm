import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { listOutboundLists, prospectDetail } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { PageHeader } from "@/components/ui/misc";
import { requireOutboundPage } from "../../gate";
import { ProspectView } from "./prospect-view";

export const metadata: Metadata = { title: "Prospect" };

export default async function ProspectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireOutboundPage("leads.view");
  const [{ prospect: p, calls }, lists] = await Promise.all([prospectDetail(actor, id), listOutboundLists(actor)]);
  return (
    <>
      <Link href="/outbound/prospects" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Prospects
      </Link>
      <PageHeader title={p.company} description={[p.contactName, p.title, p.city].filter(Boolean).join(" · ") || undefined} />
      <ProspectView
        tz={actor.timezone}
        currency={actor.currency}
        canEdit={can(actor, "leads.edit")}
        lists={lists.map((l) => ({ id: l.id, name: l.name }))}
        p={{
          id: p.id, company: p.company, contactName: p.contactName ?? "", title: p.title ?? "", phone: p.phone ?? "", email: p.email ?? "", website: p.website ?? "", city: p.city ?? "", region: p.region ?? "",
          timezone: p.timezone ?? "", niche: p.niche ?? "", listId: p.listId ?? "", notes: p.notes ?? "", stage: p.stage, dnc: p.dnc, attempts: p.attempts, setupFeeCents: p.setupFeeCents, monthlyCents: p.monthlyCents,
          lostReason: p.lostReason, nextCallAt: p.nextCallAt?.toISOString() ?? null,
        }}
        calls={calls.map((c) => ({ id: c.id, outcome: c.outcome, note: c.note, who: c.who, at: c.createdAt.toISOString(), callbackAt: c.callbackAt?.toISOString() ?? null }))}
      />
    </>
  );
}

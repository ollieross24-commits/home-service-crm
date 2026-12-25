import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { addDays } from "date-fns";
import { ChevronLeft, Search } from "lucide-react";
import { courseNames } from "@/server/domain/courses";
import { listBookingTypes, listFields, listLinks, listSaved, listProposalTemplates, listProspects, listScripts, prospectDetail, proposalDetail, startProposal } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { cardAccountFor } from "@/server/domain/payments";
import { getOrganization, listTaxRates } from "@/server/domain/organizations";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { STARTS } from "@/lib/proposals";
import { requireOutboundPage } from "../../gate";
import { DeleteTemplate, ProposalEditor } from "./editor";

export const metadata: Metadata = { title: "Proposal" };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ prospect?: string; from?: string; q?: string; send?: string }> };
const uuid = (s: string | undefined) => (s && z.uuid().safeParse(s).success ? s : null);
const missing = (e: unknown): never => {
  if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
  throw e;
};

export default async function ProposalPage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const fresh = id === "new";
  const actor = await requireOutboundPage(fresh ? "leads.edit" : "leads.view");
  if (!fresh && !uuid(id)) notFound();
  const back = (
    <Link href="/outbound/proposals" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
      <ChevronLeft className="size-4" /> Proposals
    </Link>
  );

  const forId = fresh ? uuid(sp.prospect) : null;
  if (fresh && !forId) {
    const { rows } = await listProspects(actor, { q: sp.q?.slice(0, 100) || undefined });
    return (
      <>
        {back}
        <PageHeader title="Who is it for?" />
        <Card className="max-w-2xl">
          <CardBody className="border-b border-border">
            <form className="flex gap-2">
              <Input name="q" defaultValue={sp.q ?? ""} aria-label="Search prospects" placeholder="Business, name, phone or email" autoFocus />
              <Button variant="secondary">
                <Search /> Search
              </Button>
            </form>
          </CardBody>
          {rows.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">{sp.q ? "No prospect matches that." : "Add a prospect first."}</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {rows.slice(0, 12).map((p) => (
                <li key={p.id}>
                  <Link href={`/outbound/proposals/new?prospect=${p.id}`} className="block px-5 py-3 hover:bg-surface-2/60">
                    <span className="block text-[14px] font-medium">{p.company}</span>
                    <span className="text-[12.5px] text-muted-foreground">{[p.contactName, p.city].filter(Boolean).join(", ") || "No contact name yet"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </>
    );
  }

  const templates = await listProposalTemplates(actor);
  if (forId && !sp.from) {
    const { prospect } = await prospectDetail(actor, forId).catch(missing);
    const to = (from: string) => `/outbound/proposals/new?prospect=${forId}&from=${from}`;
    return (
      <>
        {back}
        <PageHeader title={`New proposal for ${prospect.company}`} description="Pick where to start. You can change everything before you send it." />
        <div className="grid max-w-4xl items-start gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader title="Ready-made" />
            <ul className="divide-y divide-border">
              {[...STARTS.map((s) => ({ key: s.key, name: s.name, what: s.what })), { key: "blank", name: "Blank", what: "Write it from nothing." }].map((s) => (
                <li key={s.key}>
                  <Link href={to(s.key)} className="block px-5 py-3.5 hover:bg-surface-2/60">
                    <span className="block text-[14px] font-medium">{s.name}</span>
                    <span className="text-[12.5px] leading-5 text-muted-foreground">{s.what}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Your templates" />
            {templates.length === 0 ? (
              <CardBody className="text-[13.5px] text-muted-foreground">None yet. Save any proposal as a template to reuse its words and prices.</CardBody>
            ) : (
              <ul className="divide-y divide-border">
                {templates.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 pr-3 hover:bg-surface-2/60">
                    <Link href={to(t.id)} className="min-w-0 flex-1 truncate px-5 py-3.5 text-[14px] font-medium">
                      {t.name}
                    </Link>
                    <DeleteTemplate id={t.id} name={t.name} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </>
    );
  }

  const [org, taxes, scripts, links, types, fields, taught, saved] = await Promise.all([getOrganization(actor), listTaxRates(actor), listScripts(actor), listLinks(actor), listBookingTypes(actor), listFields(actor), courseNames(actor), listSaved(actor)]);
  const found = fresh ? null : await proposalDetail(actor, id).catch(missing);
  const start = forId ? await startProposal(actor, forId, sp.from).catch(missing) : null;
  const p = found?.p;
  const who = found ? found.prospect : start!.prospect;
  const stamp = (d: Date | null | undefined, f = "MMM d, h:mm a") => (d ? formatInTz(d, actor.timezone, f) : null);
  return (
    <>
      {back}
      <ProposalEditor
        key={p ? `${p.id}-${p.status}` : `new-${sp.from}`}
        id={p?.id ?? null}
        number={p?.number ?? null}
        status={p?.status ?? "draft"}
        today={formatInTz(new Date(), actor.timezone, "yyyy-MM-dd")}
        url={found?.url ?? null}
        canEdit={can(actor, "leads.edit")}
        canInvoice={can(actor, "invoices.create")}
        currency={actor.currency}
        start={{ title: p?.title ?? start!.title, body: p?.body ?? start!.body, validUntil: p ? (p.validUntil ?? "") : formatInTz(addDays(new Date(), 30), actor.timezone, "yyyy-MM-dd") }}
        prospect={who ? { id: who.id, company: who.company, contactName: who.contactName, email: who.email, phone: who.phone, dndEmail: who.dndEmail, dndSms: who.dndSms, consentBasis: who.consentBasis ?? "" } : null}
        company={p?.company ?? who!.company}
        owner={found ? found.owner : actor.userName}
        openSend={sp.send === "1" && p?.status === "draft"}
        date={stamp(p?.sentAt, "MMMM d, yyyy")}
        org={{ name: org.name, phone: org.phone, email: org.email, currency: org.currency, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl }}
        taxes={taxes.filter((t) => t.active).map((t) => ({ name: t.name, bps: t.rateBps }))}
        templates={scripts.filter((s) => s.kind === "email" || s.kind === "text").map((s) => ({ id: s.id, kind: s.kind, title: s.title, body: s.body }))}
        extras={{ fields: fields.map((f) => ({ key: f.key, label: f.label })), links: links.map((l) => ({ key: l.key, name: l.name })), books: types.filter((t) => t.active).map((t) => ({ key: t.key, name: t.name })), courses: taught.filter((c) => c.live), saved }}
        history={{ sent: stamp(p?.sentAt), opened: stamp(p?.firstOpenedAt), last: stamp(p?.lastOpenedAt), opens: p?.opens ?? 0, closed: stamp(p?.closedAt), reason: p?.declineReason ?? null }}
        signed={p?.signed && found?.signature?.signerName ? { chosen: p.signed.chosen, name: found.signature.signerName, image: found.signature.imageData, when: stamp(found.signature.signedAt, "MMMM d, yyyy 'at' h:mm a")!, ip: found.signature.ip } : null}
        invoice={found?.invoice ? { id: found.invoice.id, number: found.invoice.number, status: found.invoice.status, due: p?.signed?.dueCents ?? 0, now: found.money?.now ?? 0, left: found.money?.left ?? 0, paid: found.money?.paid ?? 0 } : null}
        canCharge={cardAccountFor(org) !== null}
      />
    </>
  );
}

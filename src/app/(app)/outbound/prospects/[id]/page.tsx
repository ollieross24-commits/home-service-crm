import { moreWords, taskWords } from "@/lib/repeats";
import { andList } from "@/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft, History } from "lucide-react";
import { courseNames } from "@/server/domain/courses";
import { listBookingTypes, listLinks, listSaved, listOutboundLists, listOwners, listPipelines, listScripts, listTags, listWorkflows, prospectDetail } from "@/server/domain/outbound";
import { aiReady } from "@/server/domain/ai";
import { clientOfProspect } from "@/server/domain/clients";
import { replySettings } from "@/server/integrations/email/replies";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { asTeam } from "@/lib/mentions";
import { formatMoney } from "@/lib/money";
import { shownStatus } from "@/lib/proposals";
import { requestWhen } from "@/lib/shop";
import { requireOutboundPage } from "../../gate";
import { ProspectView } from "./prospect-view";

export const metadata: Metadata = { title: "Prospect" };

export default async function ProspectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireOutboundPage("leads.view");
  if (!z.uuid().safeParse(id).success) notFound();
  // Gone, or somebody else's: old links and alerts can still point here.
  const missing = (e: unknown): never => {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  };
  const [d, lists, owners, pipelines, tags, ai, client, scripts, links, types, workflows, taught, replies, saved] = await Promise.all([prospectDetail(actor, id).catch(missing), listOutboundLists(actor), listOwners(actor), listPipelines(actor), listTags(actor), aiReady(actor.organizationId), clientOfProspect(actor, id), listScripts(actor), listLinks(actor), listBookingTypes(actor), listWorkflows(actor), courseNames(actor), replySettings(), listSaved(actor)]);
  const p = d.prospect;
  // A cold lead has nothing on a page of their own yet, so it isn't offered there.
  const started = ["meeting", "proposal", "won"].includes(p.stage) || p.portalOff || d.portal.openedAt !== null || d.proposals.length + d.payRequests.rows.length + d.meetings.length > 0 || d.portal.asked.length > 0 || d.files.some((f) => f.sharedAt || f.kind === "from_client");
  const iso = <T extends { at: Date }>(m: T) => ({ ...m, at: m.at.toISOString() });
  return (
    <>
      <Link href="/outbound/prospects" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Prospects
      </Link>
      <PageHeader
        title={p.company}
        description={[p.contactName, p.title, p.city].filter(Boolean).join(", ") || undefined}
        actions={can(actor, "audit.view") && !actor.ownProspectsOnly ? <Link href={`/settings/audit?record=outbound_prospects:${id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}><History /> Change history</Link> : undefined}
      />
      <ProspectView
        tz={actor.timezone}
        currency={actor.currency}
        canEdit={can(actor, "leads.edit")}
        canDelete={can(actor, "leads.delete")}
        lists={lists.map((l) => ({ id: l.id, name: l.name }))}
        owners={owners}
        team={asTeam(owners.map((o) => ({ userId: o.id, name: o.name })), actor.userId)}
        mayGiveTo={actor.ownProspectsOnly ? [actor.userId!] : null}
        pipelines={pipelines}
        allTags={tags.map((t) => t.tag)}
        ai={ai}
        repliesOn={Boolean(replies?.checkedAt)}
        client={client}
        files={d.files.map((f) => ({ id: f.id, name: f.name, type: f.type, bytes: f.bytes, at: f.at.toISOString(), shared: f.sharedAt !== null, from: f.kind === "from_client" ? ("page" as const) : f.kind === "from_form" ? ("form" as const) : null, about: f.caption }))}
        clientPage={started ? { ...d.portal, url: can(actor, "leads.edit") ? d.portal.url : "", openedAt: d.portal.openedAt?.toISOString() ?? null } : null}
        people={d.people.map((e) => ({ id: e.id, name: e.name, title: e.title ?? "", phone: e.phone ?? "", email: e.email ?? "", dnc: e.dnc, stopped: [e.dndEmail ? "emails" : null, e.dndSms ? "texts" : null].flatMap((x) => x ?? []) }))}
        fields={d.fields}
        emailProblem={d.emailProblem}
        messages={{ since: p.waitingSince?.toISOString() ?? null, conversationId: d.messages.conversationId, items: d.messages.items.map(iso), waiting: d.messages.waiting.map(iso) }}
        templates={scripts.filter((s) => s.kind === "email" || s.kind === "text").map((s) => ({ id: s.id, kind: s.kind, title: s.title, body: s.body }))}
        meetings={d.meetings.map((m) => ({ id: m.id, typeId: m.typeId, after: m.after, more: moreWords(m), title: m.title, startsAt: m.startsAt.toISOString(), host: andList([m.host, ...m.others.map((o) => o.name)].flatMap((n) => n ?? [])) }))}
        courses={taught.filter((c) => c.live)}
        types={types.filter((t) => t.active).map((t) => ({ id: t.id, key: t.key, name: t.name, priced: t.priceCents > 0, group: t.seats > 1 }))}
        proposals={d.proposals.map((x) => ({ id: x.id, number: x.number, title: x.title, shown: shownStatus(x, formatInTz(new Date(), actor.timezone, "yyyy-MM-dd")) }))}
        requests={d.payRequests.rows.map((r) => ({ id: r.id, what: r.what, total: formatMoney(r.totalCents, r.currency), status: r.status, url: r.url, when: requestWhen(r, actor.timezone), orderId: r.order?.id ?? null }))}
        till={{ can: can(actor, "leads.edit") && can(actor, "payments.collect"), ready: d.payRequests.canCharge, chargesTax: d.payRequests.chargesTax, currency: actor.currency }}
        report={d.report && { ...d.report, openedAt: d.report.openedAt?.toISOString() ?? null, createdAt: d.report.createdAt.toISOString() }}
        runs={d.runs.map((r) => ({ ...r, dueAt: r.dueAt.toISOString(), createdAt: r.createdAt.toISOString() }))}
        workflows={workflows.filter((w) => w.enabledAt).map((w) => ({ id: w.id, name: w.name }))}
        saved={saved.map((d) => ({ key: d.key, name: d.name }))}
        links={links.map((l) => ({ key: l.key, name: l.name }))}
        deals={d.deals.map((x) => ({ ...x, prospectId: p.id }))}
        tasks={d.tasks.map((t) => ({ id: t.id, title: t.title, who: t.who, dueAt: t.dueAt?.toISOString() ?? null, repeat: taskWords(t.repeat) }))}
        items={d.timeline.map((t) => ({ ...t, at: t.at.toISOString(), callbackAt: t.callbackAt?.toISOString() ?? null }))}
        p={{
          id: p.id, ownerId: p.ownerId, company: p.company, contactName: p.contactName ?? "", title: p.title ?? "", phone: p.phone ?? "", email: p.email ?? "", website: p.website ?? "", city: p.city ?? "", region: p.region ?? "",
          timezone: p.timezone ?? "", niche: p.niche ?? "", listId: p.listId ?? "", notes: p.notes ?? "", stage: p.stage, dnc: p.dnc, attempts: p.attempts, lostReason: p.lostReason, nextCallAt: p.nextCallAt?.toISOString() ?? null,
          tags: p.tags, score: p.score, custom: p.custom, consentBasis: p.consentBasis ?? "", consentNote: p.consentNote ?? "", consentAt: p.consentAt?.toISOString().slice(0, 10) ?? "", dndEmail: p.dndEmail, dndSms: p.dndSms,
        }}
      />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChevronLeft } from "lucide-react";
import { courseNames } from "@/server/domain/courses";
import { listApps, listBookingTypes, listFields, listLinks, listSaved, listOutboundLists, listOwners, listPages, listPipelines, listProducts, listProposalTemplates, listScripts, listTags, listWorkflows, workflowDetail } from "@/server/domain/outbound";
import { DomainError } from "@/server/domain/_core/errors";
import { can } from "@/server/domain/_core/actor";
import { RECIPES } from "@/lib/outbound-workflows";
import { requireOutboundPage } from "../../gate";
import { dateFields, detailFields } from "../words";
import { Builder } from "./builder";

export const metadata: Metadata = { title: "Workflow" };

export default async function WorkflowPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ id }, { from }] = await Promise.all([params, searchParams]);
  const fresh = id === "new";
  const actor = await requireOutboundPage(fresh ? "leads.edit" : "leads.view");
  if (!fresh && !z.uuid().safeParse(id).success) notFound();
  const found = fresh
    ? null
    : await workflowDetail(actor, id).catch((e) => {
        if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
        throw e;
      });
  const recipe = fresh ? RECIPES.find((r) => r.key === from) : undefined;
  const [lists, owners, pipelines, tags, fields, scripts, links, types, pages, taught, products, apps, flows, saved, offers] = await Promise.all([listOutboundLists(actor), listOwners(actor), listPipelines(actor), listTags(actor), listFields(actor), listScripts(actor), listLinks(actor), listBookingTypes(actor), listPages(actor), courseNames(actor), listProducts(actor), listApps(actor), listWorkflows(actor), listSaved(actor), listProposalTemplates(actor)]);
  const w = found?.workflow;
  const named = <T extends { id: string; name: string }>(xs: T[]) => xs.map((x) => ({ id: x.id, name: x.name }));
  return (
    <>
      <Link href="/outbound/workflows" className="mb-2 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Workflows
      </Link>
      <Builder
        key={w?.id ?? `new-${recipe?.key ?? ""}`}
        id={w?.id ?? null}
        on={!!w?.enabledAt}
        canEdit={can(actor, "leads.edit") && !actor.ownProspectsOnly}
        tz={actor.timezone}
        start={{
          name: w?.name ?? recipe?.name ?? "",
          trigger: w?.trigger ?? recipe?.trigger ?? { type: "tag", value: "", rules: [] },
          steps: w?.steps ?? recipe?.steps() ?? [],
          again: w?.again ?? recipe?.again ?? false,
          stopOnReply: w?.stopOnReply ?? recipe?.stopOnReply ?? true,
          stopOnBooked: w?.stopOnBooked ?? recipe?.stopOnBooked ?? true,
        }}
        here={found?.here ?? {}}
        runs={(found?.runs ?? []).map((r) => ({ ...r, dueAt: r.dueAt.toISOString(), createdAt: r.createdAt.toISOString(), endedAt: r.endedAt?.toISOString() ?? null }))}
        lists={named(lists)}
        owners={owners}
        tags={tags.map((t) => t.tag)}
        fields={fields}
        names={{ stages: pipelines.flatMap((p) => p.stages.map((s) => ({ id: s.id, name: `${p.name}: ${s.name}` }))), links: named(links), books: named(types), forms: named(pages), courses: named(taught), products: named(products), apps: named(apps.filter((a) => a.direction === "in")), details: detailFields(fields), dates: dateFields(fields) }}
        sendTo={named(apps.filter((a) => a.direction === "out"))}
        flows={named(flows.filter((f) => f.id !== w?.id))}
        offers={offers}
        mayCharge={can(actor, "payments.collect")}
        templates={scripts.filter((s) => s.kind === "email" || s.kind === "text").map((s) => ({ id: s.id, kind: s.kind, title: s.title, body: s.body }))}
        extras={{ fields: fields.map((f) => ({ key: f.key, label: f.label })), links: links.map((l) => ({ key: l.key, name: l.name })), books: types.filter((t) => t.active).map((t) => ({ key: t.key, name: t.name })), courses: taught.filter((c) => c.live), saved }}
      />
    </>
  );
}

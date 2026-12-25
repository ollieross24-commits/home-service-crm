import type { Metadata } from "next";
import { courseNames } from "@/server/domain/courses";
import { listBookingTypes, listFields, listLinks, listSaved, listOutboundLists, listOwners, listPipelines, listProspects, listScripts, listTags, listViews, listWorkflows, whoSeesWhat } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { localTimeLabel } from "@/lib/outbound";
import { rulesFromParam } from "@/lib/outbound-filters";
import { requireOutboundPage } from "../gate";
import { FilterBar } from "./filter-bar";
import { ProspectTable } from "./prospect-table";
import { ProspectTools } from "./prospect-tools";

export const metadata: Metadata = { title: "Prospects" };

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<{ q?: string; list?: string; page?: string; f?: string; view?: string }> }) {
  const actor = await requireOutboundPage("leads.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const [lists, views, fields, tags, owners, pipelines, scripts, links, types, workflows, taught, sees, saved] = await Promise.all([listOutboundLists(actor), listViews(actor), listFields(actor), listTags(actor), listOwners(actor), listPipelines(actor), listScripts(actor), listLinks(actor), listBookingTypes(actor), listWorkflows(actor), courseNames(actor), can(actor, "settings.manage") ? whoSeesWhat(actor) : null, listSaved(actor)]);
  const view = views.find((v) => v.id === sp.view);
  const rules = view?.rules ?? rulesFromParam(sp.f);
  const audience = { q: sp.q, listId: sp.list, rules };
  const { rows, total, pageSize } = await listProspects(actor, { ...audience, page: page - 1 });
  const now = new Date();
  const params = (extra: Record<string, string>) => {
    const n = new URLSearchParams();
    for (const k of ["q", "list", "f", "view"] as const) if (sp[k]) n.set(k, sp[k]);
    for (const [k, v] of Object.entries(extra)) n.set(k, v);
    return n;
  };
  const exportQs = params({ f: JSON.stringify(rules) });
  const named = <T extends { id: string; name: string }>(xs: T[]) => xs.map((x) => ({ id: x.id, name: x.name }));
  const filtered = Boolean(sp.q || sp.list || rules.length);
  return (
    <>
      <PageHeader title="Prospects" description="Every business you're selling to. Save a filter as a smart list and it keeps itself up to date." actions={<ProspectTools lists={named(lists)} fields={fields} canCreate={can(actor, "leads.create")} canEdit={can(actor, "leads.edit")} exportHref={can(actor, "leads.export") ? `/api/export/prospects?${exportQs}` : null} sees={sees} />} />
      <FilterBar key={`${sp.view ?? ""}|${sp.f ?? ""}`} views={views} viewId={view?.id ?? null} rules={rules} lists={named(lists)} owners={owners} fields={fields} tags={tags.map((t) => t.tag)} canEdit={can(actor, "leads.edit")} />
      <div className="mb-3 flex flex-wrap gap-2">
        <UrlSearchInput placeholder="Search business, person, city, email or phone" className="w-full sm:w-80" />
        <UrlSelect label="Call list" param="list" options={[{ value: "", label: "All call lists" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
      </div>
      <Card>
        {rows.length === 0 ? (
          filtered ? (
            <EmptyState title="Nobody matches" description="Loosen or clear the filters to see more." />
          ) : (
            <EmptyState title="Add your first prospects" description="Import a CSV of businesses, or add them one at a time." />
          )
        ) : (
          <>
            <ProspectTable
              key={`${params({})}`}
              total={total}
              audience={audience}
              lists={named(lists)}
              owners={actor.ownProspectsOnly ? owners.filter((o) => o.id === actor.userId) : owners}
              tags={tags.map((t) => t.tag)}
              workflows={workflows.filter((w) => w.enabledAt).map((w) => ({ id: w.id, name: w.name }))}
              pipelines={pipelines.map((p) => ({ id: p.id, name: p.name, stages: named(p.stages) }))}
              templates={scripts.filter((s) => s.kind === "email" || s.kind === "text").map((s) => ({ id: s.id, kind: s.kind, title: s.title, body: s.body }))}
              extras={{ fields: fields.map((f) => ({ key: f.key, label: f.label })), links: links.map((l) => ({ key: l.key, name: l.name })), books: types.filter((t) => t.active).map((t) => ({ key: t.key, name: t.name })), courses: taught.filter((c) => c.live), saved }}
              tz={actor.timezone}
              canEdit={can(actor, "leads.edit")}
              canDelete={can(actor, "leads.delete")}
              rows={rows.map((p) => ({ id: p.id, company: p.company, contactName: p.contactName, city: p.city, niche: p.niche, phone: p.phone, local: localTimeLabel(p.timezone, now), stage: p.stage, dnc: p.dnc, attempts: p.attempts, score: p.score, tags: p.tags, owner: p.owner }))}
            />
            <Pagination page={page} pageSize={pageSize} total={total} hrefFor={(p) => `/outbound/prospects?${params({ page: String(p) })}`} />
          </>
        )}
      </Card>
    </>
  );
}

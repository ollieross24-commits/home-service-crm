import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { leadFunnel, listLeadSources, listLeads, listStages } from "@/server/domain/leads";
import { listServices } from "@/server/domain/pricebook";
import { assignableMembers } from "@/server/domain/jobs";
import { PageHeader } from "@/components/ui/misc";
import { buttonVariants } from "@/components/ui/button";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { cn } from "@/lib/utils";
import { LeadsBoard, LeadsTable, LeadsToolbar } from "./leads-views";
import { Funnel } from "./funnel";

export const metadata: Metadata = { title: "Leads" };

type SP = { view?: string; q?: string; source?: string; owner?: string; range?: string; new?: string };

function rangeStart(range?: string) {
  const d = new Date();
  if (range === "7") return new Date(d.getTime() - 7 * 86400_000);
  if (range === "30") return new Date(d.getTime() - 30 * 86400_000);
  if (range === "90") return new Date(d.getTime() - 90 * 86400_000);
  if (range === "365") return new Date(d.getTime() - 365 * 86400_000);
  return undefined;
}

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const actor = await requirePagePermission("leads.view");
  const sp = await searchParams;
  const view = sp.view === "table" || sp.view === "funnel" ? sp.view : "board";
  const filters = { q: sp.q, sourceId: sp.source || undefined, ownerId: sp.owner || undefined, from: rangeStart(sp.range) };
  const [stages, sources, members, services, rows] = await Promise.all([listStages(actor), listLeadSources(actor), assignableMembers(actor), listServices(actor), listLeads(actor, filters)]);
  const funnel = view === "funnel" ? await leadFunnel(actor, filters) : null;
  const opts = {
    sources: sources.map((s) => ({ id: s.id, name: s.name })),
    stages: stages.map((s) => ({ id: s.id, name: s.name })),
    members: members.map((m) => ({ userId: m.userId, name: m.name })),
    services: services.map((s) => ({ id: s.id, name: s.name })),
  };
  const tab = (v: string, label: string) => {
    const p = new URLSearchParams(Object.entries({ ...sp, new: undefined, view: v }).filter(([, x]) => x) as [string, string][]);
    return (
      <Link href={`/leads?${p}`} className={cn("rounded px-3 py-1.5 text-[13px] font-medium", view === v ? "bg-surface shadow-sm" : "text-muted-foreground hover:text-foreground")}>
        {label}
      </Link>
    );
  };
  const exportQs = new URLSearchParams(Object.entries({ q: sp.q, source: sp.source, owner: sp.owner, range: sp.range }).filter(([, x]) => x) as [string, string][]);
  return (
    <>
      <PageHeader
        title="Leads"
        description="Everyone who might become a customer, from first contact to won."
        actions={
          <>
            {can(actor, "leads.export") && (
              <a href={`/api/export/leads?${exportQs}`} className={buttonVariants({ variant: "secondary" })}>
                <Download /> Export
              </a>
            )}
            <LeadsToolbar opts={opts} canCreate={can(actor, "leads.create")} canImport={can(actor, "leads.import")} openInitially={sp.new === "1"} />
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-md bg-surface-2 p-1">
          {tab("board", "Board")}
          {tab("table", "Table")}
          {tab("funnel", "Funnel")}
        </div>
        <Suspense>
          <UrlSearchInput placeholder="Search leads" className="min-w-52 flex-1" />
          <UrlSelect param="source" label="Source" options={[{ value: "", label: "All sources" }, ...opts.sources.map((s) => ({ value: s.id, label: s.name }))]} />
          <UrlSelect param="owner" label="Owner" options={[{ value: "", label: "Anyone" }, ...opts.members.map((m) => ({ value: m.userId, label: m.name }))]} />
          <UrlSelect
            param="range"
            label="Created"
            options={[
              { value: "", label: "Any time" },
              { value: "7", label: "Last 7 days" },
              { value: "30", label: "Last 30 days" },
              { value: "90", label: "Last 90 days" },
              { value: "365", label: "Last 12 months" },
            ]}
          />
        </Suspense>
      </div>
      {view === "board" && (
        <LeadsBoard
          stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color, kind: s.kind }))}
          leads={rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), stageChangedAt: r.stageChangedAt.toISOString(), lastContactedAt: r.lastContactedAt?.toISOString() ?? null }))}
          canEdit={can(actor, "leads.edit")}
        />
      )}
      {view === "table" && <LeadsTable leads={rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), stageChangedAt: r.stageChangedAt.toISOString(), lastContactedAt: r.lastContactedAt?.toISOString() ?? null }))} />}
      {view === "funnel" && funnel && <Funnel data={funnel} />}
    </>
  );
}

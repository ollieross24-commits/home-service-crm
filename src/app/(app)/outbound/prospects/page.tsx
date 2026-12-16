import type { Metadata } from "next";
import Link from "next/link";
import { listOutboundLists, listProspects } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatPhone } from "@/lib/phone";
import { STAGES, STAGE_INFO, localTimeLabel } from "@/lib/outbound";
import { requireOutboundPage } from "../gate";
import { ProspectTools } from "./prospect-tools";

export const metadata: Metadata = { title: "Prospects" };

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<{ q?: string; stage?: string; list?: string; page?: string }> }) {
  const actor = await requireOutboundPage("leads.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const [{ rows, total, pageSize }, lists] = await Promise.all([listProspects(actor, { q: sp.q, stage: sp.stage, listId: sp.list, page: page - 1 }), listOutboundLists(actor)]);
  const now = new Date();
  const qs = (p: number) => {
    const n = new URLSearchParams();
    if (sp.q) n.set("q", sp.q);
    if (sp.stage) n.set("stage", sp.stage);
    if (sp.list) n.set("list", sp.list);
    n.set("page", String(p));
    return `/outbound/prospects?${n}`;
  };
  return (
    <>
      <PageHeader title="Prospects" description="Every business you're calling. Import a list, or add one at a time." actions={<ProspectTools lists={lists.map((l) => ({ id: l.id, name: l.name }))} canCreate={can(actor, "leads.create")} />} />
      <div className="mb-3 flex flex-wrap gap-2">
        <UrlSearchInput placeholder="Search business, person, city or phone" className="w-full sm:w-80" />
        <UrlSelect label="Stage" param="stage" options={[{ value: "", label: "All stages" }, ...STAGES.map((s) => ({ value: s, label: STAGE_INFO[s].label }))]} />
        <UrlSelect label="List" param="list" options={[{ value: "", label: "All lists" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No prospects here" description="Import a CSV or add a business to start building your call list." />
        ) : (
          <>
            <Table>
              <THead>
                <TR>
                  <TH>Business</TH>
                  <TH>Phone</TH>
                  <TH>Their time</TH>
                  <TH>Stage</TH>
                  <TH>Tries</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((p) => (
                  <TR key={p.id}>
                    <TD>
                      <Link href={`/outbound/prospects/${p.id}`} className="font-medium hover:underline">
                        {p.company}
                      </Link>
                      <p className="text-[12.5px] text-muted-foreground">{[p.contactName, p.city, p.niche].filter(Boolean).join(" · ")}</p>
                    </TD>
                    <TD className="whitespace-nowrap">{p.phone ? formatPhone(p.phone) : "–"}</TD>
                    <TD className="whitespace-nowrap text-muted-foreground">{localTimeLabel(p.timezone, now) ?? "–"}</TD>
                    <TD>
                      {p.dnc ? <Badge tone="danger">Do not call</Badge> : <Badge tone={p.stage === "won" ? "success" : p.stage === "lost" ? "neutral" : "primary"}>{STAGE_INFO[p.stage as keyof typeof STAGE_INFO]?.label ?? p.stage}</Badge>}
                    </TD>
                    <TD className="tabular-nums">{p.attempts}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={total} hrefFor={qs} />
          </>
        )}
      </Card>
    </>
  );
}

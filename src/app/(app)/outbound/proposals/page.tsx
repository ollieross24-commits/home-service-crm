import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { listProposals } from "@/server/domain/outbound";
import { can } from "@/server/domain/_core/actor";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { STATUS_LABEL, proposalTotals, shownStatus } from "@/lib/proposals";
import { cn } from "@/lib/utils";
import { requireOutboundPage } from "../gate";

export const metadata: Metadata = { title: "Proposals" };

const TABS = [
  { key: "", label: "All", has: () => true },
  { key: "draft", label: "Drafts", has: (s: string) => s === "draft" },
  { key: "waiting", label: "Waiting on them", has: (s: string) => s === "sent" || s === "opened" },
  { key: "signed", label: "Signed", has: (s: string) => s === "signed" },
  { key: "closed", label: "Closed", has: (s: string) => ["declined", "withdrawn", "expired"].includes(s) },
];

export default async function ProposalsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const [{ show = "" }, actor] = await Promise.all([searchParams, requireOutboundPage("leads.view")]);
  const today = formatInTz(new Date(), actor.timezone, "yyyy-MM-dd");
  const all = (await listProposals(actor)).map((p) => {
    // Before they sign, only what they can't leave out is counted.
    const t = proposalTotals(p.body, p.signed?.chosen ?? []);
    return { ...p, shown: shownStatus(p, today), once: t.once.subtotal, monthly: t.monthly.subtotal };
  });
  const tab = TABS.find((t) => t.key === show) ?? TABS[0];
  const rows = all.filter((p) => tab.has(p.shown));
  const money = (c: number) => formatMoney(c, actor.currency, { showCents: c % 100 !== 0 });
  const edit = can(actor, "leads.edit");
  return (
    <>
      <PageHeader
        title="Proposals"
        description="Send a price they can sign on their phone. Signing wins the deal."
        actions={
          edit ? (
            <Link href="/outbound/proposals/new" className={buttonVariants()}>
              <Plus /> New proposal
            </Link>
          ) : undefined
        }
      />
      {all.length > 0 && (
        <nav aria-label="Show" className="mb-3 flex flex-wrap gap-1">
          {TABS.map((t) => (
            <Link key={t.key} href={t.key ? `/outbound/proposals?show=${t.key}` : "/outbound/proposals"} aria-current={t === tab ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-[13.5px] text-muted-foreground hover:bg-surface-2", t === tab && "bg-surface-2 font-medium text-foreground")}>
              {t.label} <span className="tabular-nums text-muted-foreground">{all.filter((p) => t.has(p.shown)).length}</span>
            </Link>
          ))}
        </nav>
      )}
      <Card>
        {rows.length === 0 ? (
          <EmptyState title={all.length ? "None here" : "No proposals yet"} description={all.length ? "Pick another tab to see the rest." : "Start from a ready-made one for a website, ads or a Squall account, then change the words and prices."} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Proposal</TH>
                <TH>Status</TH>
                <TH className="text-right">One time</TH>
                <TH className="text-right">Monthly</TH>
                <TH className="text-right">Last change</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((p) => {
                const at = p.closedAt ?? p.firstOpenedAt ?? p.sentAt ?? p.createdAt;
                return (
                  <TR key={p.id}>
                    <TD className="min-w-52">
                      <Link href={`/outbound/proposals/${p.id}`} className="font-medium hover:underline">
                        {p.title}
                      </Link>
                      <p className="text-[12.5px] text-muted-foreground">
                        {p.number}, {p.company}
                        {p.owner ? `, ${p.owner}` : ""}
                      </p>
                    </TD>
                    <TD>
                      <Badge tone={STATUS_LABEL[p.shown].tone}>{STATUS_LABEL[p.shown].label}</Badge>
                    </TD>
                    <TD className="text-right tabular-nums">{p.once ? money(p.once) : "–"}</TD>
                    <TD className="text-right tabular-nums">{p.monthly ? money(p.monthly) : "–"}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{formatInTz(at, actor.timezone, "MMM d")}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}

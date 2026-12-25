import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Ticket } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listReferralCards } from "@/server/domain/referrals/cards";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { referralCardTerms } from "@/lib/referral-card-terms";
import { fmtTz } from "@/lib/tz-input";
import { CardSettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Referral cards" };

const STATUS = { active: { label: "Available", tone: "info" }, used: { label: "Used", tone: "success" }, void: { label: "Cancelled", tone: "neutral" } } as const;

export default async function ReferralCardsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const actor = await requirePagePermission("customers.view");
  const sp = await searchParams;
  const d = await listReferralCards(actor, { q: sp.q, status: sp.status, page: Number(sp.page) || 1 });
  const money = (c: number) => formatMoney(c, actor.currency);
  const qs = (page: number) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]);
    p.set("page", String(page));
    return `/customers/referral-cards?${p.toString()}`;
  };
  const tp = referralCardTerms({ business: actor.organizationName, amount: formatMoney(d.cfg.amountCents, actor.currency, { showCents: d.cfg.amountCents % 100 !== 0 }), perHouse: d.cfg.perHouse, neededBeforeOwn: d.cfg.neededBeforeOwn, extraTerms: d.cfg.extraTerms, contact: { email: null, phone: null, website: null } });
  const symbol = (0).toLocaleString("en-CA", { style: "currency", currency: actor.currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: 0 }).replace(/[0-9.,\s]/g, "");
  return (
    <>
      <PageHeader
        title="Referral cards"
        description="Numbered cards every customer can hand to friends. Each ID is tracked from the day it is made to the bill it was used on."
        actions={
          <Link href="/customers/referrals" className={buttonVariants({ variant: "secondary" })}>
            <ArrowLeft /> Referral links
          </Link>
        }
      />
      <div className="space-y-5">
        <CardSettingsForm cfg={d.cfg} terms={tp.terms} privacy={tp.privacy} currencySymbol={symbol || "$"} canSettings={can(actor, "settings.manage")} canIssue={can(actor, "customers.edit")} />
        {d.cfg.enabled && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ["Customers with cards", String(d.stats.houses)],
                ["Cards used", `${d.stats.used} of ${d.stats.cards}`],
                ["Brought in as new customers", String(d.stats.newCustomers)],
                ["Given off in total", money(d.stats.givenCents)],
              ].map(([k, v]) => (
                <Card key={k} className="p-3.5">
                  <p className="text-caption text-muted-foreground">{k}</p>
                  <p className="mt-0.5 text-page font-semibold tabular">{v}</p>
                </Card>
              ))}
            </div>
            <Card>
              <div className="flex flex-wrap gap-2 border-b border-border p-3">
                <Suspense>
                  <UrlSearchInput placeholder="Search card ID or customer" className="min-w-0 flex-1" />
                  <UrlSelect param="status" label="Status" options={[{ value: "", label: "Any status" }, { value: "active", label: "Available" }, { value: "used", label: "Used" }, { value: "void", label: "Cancelled" }]} />
                </Suspense>
              </div>
              {d.rows.length === 0 ? (
                <EmptyState icon={<Ticket />} title="No cards yet" description="Cards are made when a customer's first bill is paid, or from a customer's page." />
              ) : (
                <Table>
                  <THead>
                    <TR>
                      <TH>Card ID</TH>
                      <TH>Given to</TH>
                      <TH className="text-right">Worth</TH>
                      <TH>Status</TH>
                      <TH className="hidden md:table-cell">Used by</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {d.rows.map((r) => {
                      const st = STATUS[r.card.status as keyof typeof STATUS] ?? STATUS.active;
                      return (
                        <TR key={r.card.id}>
                          <TD>
                            <Link href={`/customers/${r.card.ownerCustomerId}`} className="font-mono text-small font-medium text-primary hover:underline">
                              {r.card.code}
                            </Link>
                          </TD>
                          <TD>
                            {r.ownerName}
                            {r.card.givenTo && <span className="block text-caption text-muted-foreground">handed to {r.card.givenTo}</span>}
                          </TD>
                          <TD className="text-right tabular">{money(r.card.amountCents)}</TD>
                          <TD>
                            <Badge tone={st.tone}>{st.label}</Badge>
                          </TD>
                          <TD className="hidden text-muted-foreground md:table-cell">
                            {r.card.status === "used" ? (
                              <>
                                {r.card.usedAs === "owner" ? "The house itself" : r.usedByName}{r.card.usedAs === "new" && !r.counted && <span className="block text-caption text-warning-text">bill not paid yet</span>}
                                {r.invoiceNumber != null && <span className="block text-caption">invoice #{r.invoiceNumber}{r.card.usedAt ? ` · ${fmtTz(r.card.usedAt, actor.timezone, "MMM d, yyyy")}` : ""}</span>}
                              </>
                            ) : (
                              "—"
                            )}
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              )}
            </Card>
            <Pagination page={Number(sp.page) || 1} pageSize={d.per} total={d.total} hrefFor={qs} />
          </>
        )}
      </div>
    </>
  );
}

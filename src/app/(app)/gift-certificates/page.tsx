import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Gift, Settings2 } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listGiftCertificates } from "@/server/domain/gift-certificates";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { NewCertificateButton } from "./new-certificate";

export const metadata: Metadata = { title: "Gift certificates" };

const STATUS: Record<string, { label: string; tone: "success" | "neutral" | "warning" | "danger" }> = {
  draft: { label: "No value yet", tone: "warning" },
  active: { label: "Active", tone: "success" },
  used: { label: "Used", tone: "neutral" },
  void: { label: "Void", tone: "danger" },
};

export default async function GiftCertificatesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const actor = await requirePagePermission(["invoices.view", "payments.collect"]);
  const sp = await searchParams;
  const d = await listGiftCertificates(actor, { q: sp.q, status: sp.status, page: Number(sp.page) || 1 });
  const money = (c: number) => formatMoney(c, actor.currency);
  const qs = (page: number) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]);
    p.set("page", String(page));
    return `/gift-certificates?${p.toString()}`;
  };
  const manage = can(actor, "invoices.create");
  return (
    <>
      <PageHeader
        title="Gift certificates"
        description="Numbered certificates you print or sell online. Every number is logged here, and the value comes off the bill when a customer uses it."
        actions={
          <>
            {can(actor, "settings.manage") && (
              <Link href="/settings/gift-certificates" className={buttonVariants({ variant: "secondary" })}>
                <Settings2 /> Design &amp; online sales
              </Link>
            )}
            {manage && <NewCertificateButton />}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Still owed to customers", money(d.stats.outstandingCents)],
          ["Active certificates", String(d.stats.active)],
          ["Total sold", money(d.stats.soldCents)],
          ["Waiting to ship", String(d.stats.toShip)],
        ].map(([k, v]) => (
          <Card key={k} className="p-3.5">
            <p className="text-[12px] text-muted-foreground">{k}</p>
            <p className="mt-0.5 text-[20px] font-semibold tabular">{v}</p>
          </Card>
        ))}
      </div>
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Suspense>
            <UrlSearchInput placeholder="Search number, name or email" className="min-w-0 flex-1" />
            <UrlSelect param="status" label="Status" options={[{ value: "", label: "Any status" }, { value: "active", label: "Active" }, { value: "used", label: "Used" }, { value: "draft", label: "No value yet" }, { value: "void", label: "Void" }]} />
          </Suspense>
        </div>
        {d.rows.length === 0 ? (
          <EmptyState icon={<Gift />} title="No gift certificates yet" description="Make one to print, or turn on online sales so customers can buy from your website." action={manage ? <NewCertificateButton /> : undefined} />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Number</TH>
                <TH className="hidden sm:table-cell">For / from</TH>
                <TH className="text-right">Value</TH>
                <TH className="text-right">Left</TH>
                <TH>Status</TH>
                <TH className="hidden md:table-cell">Issued</TH>
              </TR>
            </THead>
            <TBody>
              {d.rows.map((c) => {
                const st = STATUS[c.status] ?? STATUS.active;
                const who = [c.toName && `For ${c.toName}`, (c.purchaserName || c.fromName) && `from ${c.purchaserName || c.fromName}`].filter(Boolean).join(" ");
                return (
                  <TR key={c.id}>
                    <TD>
                      <Link href={`/gift-certificates/${c.id}`} className="font-mono text-[13px] font-medium text-primary hover:underline">
                        {c.code}
                      </Link>
                      {c.source === "online" && <Badge className="ml-2">Online</Badge>}
                    </TD>
                    <TD className="hidden text-muted-foreground sm:table-cell">{who || "—"}</TD>
                    <TD className="text-right tabular">{c.valueCents == null ? "—" : money(c.valueCents)}</TD>
                    <TD className="text-right tabular">{c.valueCents == null ? "—" : money(Math.max(0, c.valueCents - c.usedCents))}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {c.delivery === "shipped" && !c.shippedAt && c.status !== "void" && <Badge tone="warning">To ship</Badge>}
                      </div>
                    </TD>
                    <TD className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{c.issuedOn ? fmtTz(new Date(`${c.issuedOn}T12:00:00Z`), "UTC", "MMM d, yyyy") : "—"}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <Pagination page={Number(sp.page) || 1} pageSize={d.per} total={d.total} hrefFor={qs} />
    </>
  );
}

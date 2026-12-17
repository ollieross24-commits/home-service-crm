import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarHeart, Ticket, Download, Gift, Upload, Users } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listCustomerTags, listCustomers } from "@/server/domain/customers";
import { listLeadSources } from "@/server/domain/leads";
import { listCustomFields } from "@/server/domain/custom-fields";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/ui/pagination";
import { UrlSearchInput, UrlSelect } from "@/components/ui/search-input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { NewCustomerButton } from "./new-customer-button";

export const metadata: Metadata = { title: "Customers" };

type SP = { q?: string; tag?: string; status?: string; sort?: string; page?: string; new?: string };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const actor = await requirePagePermission(["customers.view", "customers.view_assigned"]);
  const sp = await searchParams;
  const status = (sp.status as "active" | "archived" | "all") || "active";
  const [data, tags, sources, fields] = await Promise.all([
    listCustomers(actor, { q: sp.q, tag: sp.tag, status, sort: (sp.sort as "name" | "recent" | "revenue") || "name", page: Number(sp.page) || 1 }),
    listCustomerTags(actor),
    listLeadSources(actor),
    listCustomFields(actor, "customer"),
  ]);
  const qs = (page: number) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]);
    p.set("page", String(page));
    return `/customers?${p.toString()}`;
  };
  return (
    <>
      <PageHeader
        title="Customers"
        description="Everyone you've worked for, with their jobs, money and history in one place."
        actions={
          <>
            {can(actor, "jobs.view") && can(actor, "customers.view") && (
              <Link href="/customers/due" className={buttonVariants({ variant: "secondary" })}>
                <CalendarHeart /> Due for service
              </Link>
            )}
            {can(actor, "customers.view") && (
              <Link href="/customers/referrals" className={buttonVariants({ variant: "secondary" })}>
                <Gift /> Referrals
              </Link>
            )}
            {can(actor, "customers.view") && (
              <Link href="/customers/referral-cards" className={buttonVariants({ variant: "secondary" })}>
                <Ticket /> Referral cards
              </Link>
            )}
            {can(actor, "customers.export") && (
              <a href={`/api/export/customers?${new URLSearchParams({ q: sp.q ?? "", tag: sp.tag ?? "", status })}`} className={buttonVariants({ variant: "secondary" })}>
                <Download /> Export CSV
              </a>
            )}
            {can(actor, "settings.manage") && (
              <Link href="/settings/import" className={buttonVariants({ variant: "secondary" })}>
                <Upload /> Import
              </Link>
            )}
            {can(actor, "customers.create") && (
              <NewCustomerButton sources={sources.map((s) => ({ id: s.id, name: s.name }))} customFields={fields.map((f) => ({ key: f.key, label: f.label, type: f.type, options: f.options, required: f.required }))} openInitially={sp.new === "1"} />
            )}
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <Suspense>
            <UrlSearchInput placeholder="Search name, phone, email or address" className="min-w-60 flex-1" />
            <UrlSelect
              param="status"
              label="Status"
              options={[
                { value: "", label: "Active" },
                { value: "archived", label: "Archived" },
                { value: "all", label: "All" },
              ]}
            />
            <UrlSelect param="tag" label="Tag" options={[{ value: "", label: "Any tag" }, ...tags.map((t) => ({ value: t.tag, label: `${t.tag} (${t.count})` }))]} />
            <UrlSelect
              param="sort"
              label="Sort"
              options={[
                { value: "", label: "Name A–Z" },
                { value: "recent", label: "Newest" },
                { value: "revenue", label: "Top revenue" },
              ]}
            />
          </Suspense>
        </div>
        {data.rows.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={sp.q ? "No customers match" : "No customers yet"}
            description={sp.q ? "Try a different search." : "Add your first customer, convert a lead when they say yes, or bring your list over from your old CRM."}
            action={
              !sp.q && can(actor, "settings.manage") ? (
                <Link href="/settings/import" className={buttonVariants({ variant: "secondary" })}>
                  <Upload /> Import from another CRM
                </Link>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Customer</TH>
                <TH className="hidden lg:table-cell">Address</TH>
                <TH className="hidden md:table-cell">Phone</TH>
                <TH className="hidden sm:table-cell text-right">Jobs</TH>
                <TH className="text-right">Lifetime</TH>
                <TH className="hidden xl:table-cell">Last service</TH>
              </TR>
            </THead>
            <TBody>
              {data.rows.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <Link href={`/customers/${c.id}`} className="font-medium hover:text-primary hover:underline">
                      {c.displayName}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {c.type === "commercial" && <Badge tone="info">Commercial</Badge>}
                      {c.archivedAt && <Badge>Archived</Badge>}
                      {c.tags.slice(0, 3).map((t) => (
                        <Badge key={t}>{t}</Badge>
                      ))}
                    </div>
                  </TD>
                  <TD className="hidden max-w-64 truncate text-muted-foreground lg:table-cell">{c.address ?? "—"}</TD>
                  <TD className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{c.phone ? formatPhone(c.phone) : "—"}</TD>
                  <TD className="hidden text-right tabular sm:table-cell">{c.jobCount}</TD>
                  <TD className="text-right tabular font-medium">{formatMoney(c.lifetimeRevenueCents)}</TD>
                  <TD className="hidden text-muted-foreground xl:table-cell">{c.lastServiceAt ? fmtTz(c.lastServiceAt, actor.timezone, "MMM d, yyyy") : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} hrefFor={qs} />
      </Card>
    </>
  );
}

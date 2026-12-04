import Link from "next/link";
import { BUSINESS_FILTERS, listBusinesses, type BusinessFilter } from "@/server/domain/platform/admin";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { UrlSearchInput } from "@/components/ui/search-input";
import { Badge } from "@/components/ui/badge";
import { requireStaffPage } from "../session";
import { STATUS_LABEL, StatusBadge, fmtDate } from "../labels";

export const metadata = { title: "Businesses" };

const FILTER_LABEL: Record<BusinessFilter, string> = { all: "All", suspended: "Suspended", demo: "Demos", ...STATUS_LABEL } as Record<BusinessFilter, string>;

export default async function Businesses({ searchParams }: { searchParams: Promise<{ q?: string; filter?: string }> }) {
  const me = await requireStaffPage();
  const sp = await searchParams;
  const filter = (BUSINESS_FILTERS as readonly string[]).includes(sp.filter ?? "") ? (sp.filter as BusinessFilter) : "all";
  const rows = await listBusinesses(me, { q: sp.q, filter });
  const href = (f: string) => `/admin/businesses?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(f !== "all" ? { filter: f } : {}) })}`;
  return (
    <div className="space-y-4">
      <h1 className="text-[20px] font-semibold tracking-tight">Businesses</h1>
      <UrlSearchInput placeholder="Search by business, owner, email or phone" className="max-w-md" />
      <nav aria-label="Filter" className="-mx-4 overflow-x-auto px-4">
        <ul className="flex gap-1.5">
          {BUSINESS_FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={href(f)}
                aria-current={f === filter ? "true" : undefined}
                className={`block whitespace-nowrap rounded-full border px-3 py-1 text-[13px] ${f === filter ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {FILTER_LABEL[f]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No businesses match" />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((b) => (
              <li key={b.id}>
                <Link href={`/admin/businesses/${b.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2 sm:px-5">
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="block truncate text-[14px] font-medium">{b.name}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">{b.owner ?? "No owner"}</span>
                  </span>
                  <span className="text-[12.5px] text-muted-foreground tabular">
                    {b.people} {b.people === 1 ? "person" : "people"} · {b.industries.includes("vending") ? (b.industries.length > 1 ? "Service + vending" : "Vending") : "Service"} · joined {fmtDate(b.createdAt)}
                    {b.status === "trialing" && b.trialEndsAt ? ` · trial ends ${fmtDate(b.trialEndsAt)}` : ""}
                  </span>
                  <span className="flex gap-1.5">
                    {b.discountPercent ? <Badge tone="primary">{b.discountPercent}% off</Badge> : null}
                    <StatusBadge status={b.status} suspended={Boolean(b.suspendedAt)} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {rows.length === 200 && <p className="text-[12.5px] text-muted-foreground">Showing the newest 200. Search to find others.</p>}
    </div>
  );
}

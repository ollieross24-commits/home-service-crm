import Link from "next/link";
import { listPeople } from "@/server/domain/platform/admin";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { UrlSearchInput } from "@/components/ui/search-input";
import { Badge } from "@/components/ui/badge";
import { requireStaffPage } from "../session";
import { fmtDate } from "../labels";

export const metadata = { title: "People" };

export default async function People({ searchParams }: { searchParams: Promise<{ q?: string; banned?: string }> }) {
  const me = await requireStaffPage();
  const sp = await searchParams;
  const banned = sp.banned === "1";
  const rows = await listPeople(me, { q: sp.q, banned });
  return (
    <div className="space-y-4">
      <h1 className="text-[20px] font-semibold tracking-tight">People</h1>
      <div className="flex flex-wrap items-center gap-3">
        <UrlSearchInput placeholder="Search by name or email" className="min-w-0 max-w-md flex-1" />
        <Link href={banned ? "/admin/people" : "/admin/people?banned=1"} className="text-[13px] text-primary hover:underline">
          {banned ? "Show everyone" : "Show banned only"}
        </Link>
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="Nobody matches" />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((p) => (
              <li key={p.id}>
                <Link href={`/admin/people/${p.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2 sm:px-5">
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="block truncate text-[14px] font-medium">{p.name}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">{p.email}</span>
                  </span>
                  <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">
                    {p.businesses ?? "No business"} · last seen {fmtDate(p.lastSeen)}
                  </span>
                  <span className="flex gap-1.5">
                    {p.staffRole && <Badge tone="primary">Staff · {p.staffRole}</Badge>}
                    {p.bannedAt && <Badge tone="danger">Banned</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

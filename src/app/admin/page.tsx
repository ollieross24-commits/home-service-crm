import Link from "next/link";
import { platformOverview, listBusinesses, listActivity } from "@/server/domain/platform/admin";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { requireStaffPage } from "./session";
import { StatusBadge, describe, fmtDate } from "./labels";

export const metadata = { title: "Overview" };

export default async function AdminHome() {
  const me = await requireStaffPage();
  const [o, recent, activity] = await Promise.all([platformOverview(me), listBusinesses(me, { limit: 8 }), listActivity(me, 8)]);
  const tiles: [string, string, string?][] = [
    ["Monthly revenue", formatMoney(o.mrrCents), o.billingOn ? undefined : "Subscriptions are off"],
    ["Paying", String(o.counts.active ?? 0), o.counts.past_due ? `${o.counts.past_due} with a failed payment` : undefined],
    ["On a trial", String(o.counts.trialing ?? 0)],
    ["New in 30 days", String(o.signups)],
    ["Businesses", String(o.businesses), `${o.counts.comped ?? 0} free · ${o.counts.canceled ?? 0} cancelled`],
    ["People", String(o.people), o.banned ? `${o.banned} banned` : undefined],
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-[20px] font-semibold tracking-tight">Overview</h1>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="rounded-xl border border-border bg-surface p-3.5">
            <dt className="text-[12.5px] text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-[22px] font-semibold tabular tracking-tight">{value}</dd>
            {note && <dd className="text-[12px] text-muted-foreground">{note}</dd>}
          </div>
        ))}
      </dl>
      {o.suspended > 0 && (
        <p className="text-[13.5px]">
          <Link href="/admin/businesses?filter=suspended" className="text-primary hover:underline">
            {o.suspended} suspended business{o.suspended === 1 ? "" : "es"}
          </Link>
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Newest businesses" actions={<Link href="/admin/businesses" className="text-[13px] text-primary hover:underline">All</Link>} />
          <ul className="divide-y divide-border">
            {recent.map((b) => (
              <li key={b.id}>
                <Link href={`/admin/businesses/${b.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{b.name}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">{b.owner ?? "No owner"} · {fmtDate(b.createdAt)}</span>
                  </span>
                  <StatusBadge status={b.status} suspended={Boolean(b.suspendedAt)} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Recent staff activity" actions={<Link href="/admin/activity" className="text-[13px] text-primary hover:underline">All</Link>} />
          {activity.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">Nothing yet. Changes staff make show up here.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {activity.map((a) => (
                <li key={a.id} className="px-5 py-3 text-[13.5px]">
                  <span className="font-medium">{a.targetName ?? "—"}</span>
                  <span className="block text-muted-foreground">
                    {describe(a.action, a.detail)} · {a.by ?? "Someone"} · {fmtDate(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

import Link from "next/link";
import { listActivity } from "@/server/domain/platform/admin";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { requireStaffPage } from "../session";
import { describe, fmtDate } from "../labels";

export const metadata = { title: "Activity" };

const HREF: Record<string, string> = { business: "/admin/businesses/", person: "/admin/people/", staff: "/admin/people/" };

export default async function Activity() {
  const me = await requireStaffPage();
  const rows = await listActivity(me);
  return (
    <div className="space-y-4">
      <h1 className="text-[20px] font-semibold tracking-tight">Activity</h1>
      <p className="text-[13.5px] text-muted-foreground">Every change Squall staff make here, newest first.</p>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="Nothing yet" />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((a) => (
              <li key={a.id} className="px-4 py-3 text-[13.5px] sm:px-5">
                {a.targetId ? (
                  <Link href={`${HREF[a.targetType]}${a.targetId}`} className="font-medium hover:underline">
                    {a.targetName ?? "—"}
                  </Link>
                ) : (
                  <span className="font-medium">{a.targetName ?? "—"}</span>
                )}
                <span className="block">{describe(a.action, a.detail)}</span>
                <span className="block text-[12.5px] text-muted-foreground">
                  {a.by ?? "Someone"} · {fmtDate(a.createdAt)} {new Date(a.createdAt).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

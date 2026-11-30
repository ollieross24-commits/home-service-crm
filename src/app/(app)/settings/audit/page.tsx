import type { Metadata } from "next";
import { and, desc, eq, sql } from "drizzle-orm";
import { requirePagePermission } from "@/server/auth/context";
import { query } from "@/server/domain/_core/command";
import { auditLogs, user } from "@/server/db/schema";
import { formatInTz } from "@/lib/dates";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Audit log" };

const ENTITY_LABEL: Record<string, string> = {
  organizations: "Company",
  roles: "Role",
  memberships: "Team member",
  invitations: "Invitation",
  tax_rates: "Tax rate",
  integrations: "Integration",
};

function summarize(before: unknown, after: unknown): string {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  if (!before) return Object.entries(a).filter(([k]) => ["name", "email", "status", "rate_bps", "key"].includes(k)).map(([k, v]) => `${k}: ${String(v)}`).join(", ");
  if (!after) return "deleted";
  const changed = Object.keys(a).filter((k) => !["updated_at", "created_at"].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  return changed.map((k) => `${k.replaceAll("_", " ")}`).join(", ");
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ entity?: string }> }) {
  const actor = await requirePagePermission("audit.view");
  const { entity } = await searchParams;
  const rows = await query(actor, null, (tx) =>
    tx
      .select({ log: auditLogs, actorName: user.name })
      .from(auditLogs)
      .leftJoin(user, eq(user.id, auditLogs.actorUserId))
      .where(and(eq(auditLogs.organizationId, actor.organizationId), entity ? eq(auditLogs.entityType, entity) : sql`true`))
      .orderBy(desc(auditLogs.createdAt))
      .limit(200),
  );
  return (
    <Card>
      <CardHeader title="Audit log" description="Who changed sensitive settings, roles, team access and financial records. Entries can't be edited or deleted." />
      {rows.length === 0 ? (
        <EmptyState title="Nothing recorded yet" />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>When</TH>
              <TH>Who</TH>
              <TH>What</TH>
              <TH className="hidden md:table-cell">Changes</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map(({ log, actorName }) => (
              <TR key={log.id}>
                <TD className="whitespace-nowrap tabular text-muted-foreground">{formatInTz(log.createdAt, actor.timezone, "MMM d, h:mm a")}</TD>
                <TD>{actorName ?? <span className="text-muted-foreground">System</span>}</TD>
                <TD>
                  <Badge tone={log.action === "delete" ? "danger" : log.action === "insert" ? "success" : "neutral"}>{log.action}</Badge>{" "}
                  {ENTITY_LABEL[log.entityType] ?? log.entityType}
                </TD>
                <TD className="hidden max-w-md truncate text-[13px] text-muted-foreground md:table-cell">{summarize(log.before, log.after)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

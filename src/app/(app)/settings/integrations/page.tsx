import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { formatDistanceToNow } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { query } from "@/server/domain/_core/command";
import { outboundEmails } from "@/server/db/schema";
import { emailProviderStatus } from "@/server/integrations/email";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Integrations" };

type Status = "connected" | "not_connected" | "planned";

export default async function IntegrationsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.integrations"]);
  const email = emailProviderStatus();
  const recent = await query(actor, null, (tx) =>
    tx.select().from(outboundEmails).where(eq(outboundEmails.organizationId, actor.organizationId)).orderBy(desc(outboundEmails.createdAt)).limit(20),
  );

  const items: { name: string; purpose: string; status: Status; detail: string }[] = [
    {
      name: "Email (Resend)",
      purpose: "Invitations, estimates, invoices, receipts and reminders.",
      status: email.connected ? "connected" : "not_connected",
      detail: email.connected
        ? `Sending as ${email.from}`
        : "Not connected. Emails are recorded below but not delivered. To connect: create a Resend account, verify rosswashespei.ca, and set RESEND_API_KEY and EMAIL_FROM in the server environment.",
    },
    { name: "Stripe", purpose: "Card payments, saved cards, refunds and payouts.", status: "planned", detail: "Arrives in Phase 3 (Money)." },
    { name: "Quo (OpenPhone)", purpose: "Two-way SMS and call history in the Inbox.", status: "planned", detail: "Arrives in Phase 6 (Communications). You'll need a Quo API key." },
    { name: "Google Maps", purpose: "Address lookup, routes, distance and the canvassing map.", status: "planned", detail: "Arrives with the calendar (Phase 2) and canvassing (Phase 7)." },
    { name: "Claude AI", purpose: "AI business assistant and receipt reading.", status: "planned", detail: "Arrives in Phase 8 (Intelligence)." },
  ];

  const tone = { connected: "success", not_connected: "warning", planned: "neutral" } as const;
  const label = { connected: "Connected", not_connected: "Not connected", planned: "Planned" } as const;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Integrations" description="The real connection status of every outside service." />
        <ul className="divide-y divide-border">
          {items.map((i) => (
            <li key={i.name} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-start sm:gap-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i.name}</p>
                <p className="text-[13px] text-muted-foreground">{i.purpose}</p>
                <p className="mt-1 text-[12.5px] text-subtle-foreground">{i.detail}</p>
              </div>
              <Badge tone={tone[i.status]}>{label[i.status]}</Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader title="Recent emails" description="Every email the system tried to send, with its actual result." />
        {recent.length === 0 ? (
          <CardBody>
            <EmptyState title="No emails yet" />
          </CardBody>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>To</TH>
                <TH>Subject</TH>
                <TH>Status</TH>
                <TH className="hidden md:table-cell">When</TH>
              </TR>
            </THead>
            <TBody>
              {recent.map((e) => (
                <TR key={e.id}>
                  <TD className="max-w-48 truncate">{e.toAddress}</TD>
                  <TD className="max-w-72 truncate">{e.subject}</TD>
                  <TD>
                    <Badge tone={e.status === "sent" || e.status === "delivered" ? "success" : e.status === "not_sent" ? "warning" : e.status === "queued" ? "neutral" : "danger"} title={e.error ?? undefined}>
                      {e.status === "not_sent" ? "Not sent" : e.status}
                    </Badge>
                  </TD>
                  <TD className="hidden text-muted-foreground md:table-cell">{formatDistanceToNow(e.createdAt, { addSuffix: true })}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

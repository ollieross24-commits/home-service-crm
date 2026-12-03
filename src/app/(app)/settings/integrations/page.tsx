import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { formatDistanceToNow } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { query } from "@/server/domain/_core/command";
import { outboundEmails } from "@/server/db/schema";
import { emailProviderStatus } from "@/server/integrations/email";
import { paymentsStatus } from "@/server/integrations/payments";
import { cardAccountFor } from "@/server/domain/payments";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { storageStatus } from "@/server/integrations/storage";
import { smsStatus } from "@/server/integrations/sms";
import { listNumbers } from "@/server/domain/inbox";
import { can } from "@/server/domain/_core/actor";
import { QuoNumbers } from "./quo-numbers";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/misc";
import { appUrl } from "@/lib/app-url";

export const metadata: Metadata = { title: "Integrations" };

type Status = "connected" | "not_connected" | "planned";

export default async function IntegrationsPage() {
  const actor = await requirePagePermission(["settings.view", "settings.integrations"]);
  const email = emailProviderStatus();
  const [orgRow] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const cards = cardAccountFor(orgRow);
  const sms = smsStatus();
  const numbers = await listNumbers(actor);
  const hook = `${appUrl()}/api/webhooks/quo`;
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
    {
      name: "Stripe (card payments)",
      purpose: "Customers pay invoices by card into your own Stripe account; refunds and disputes sync back.",
      status: cards ? "connected" : "not_connected",
      detail: cards
        ? cards.account
          ? `Connected to your Stripe account ${cards.account} (${paymentsStatus().mode} mode).`
          : `Using the platform's own Stripe account (${paymentsStatus().mode} mode). Webhook: ${appUrl()}/api/webhooks/stripe`
        : "Not connected. Connect your Stripe account under Settings → Payments & subscription.",
    },
    {
      name: "File storage",
      purpose: "Job photos, receipts and documents.",
      status: storageStatus().kind !== "local" ? "connected" : "not_connected",
      detail: storageStatus().kind === "s3" ? "Using an S3-compatible bucket." : storageStatus().kind === "supabase" ? "Using a private bucket in your Supabase project." : "Using the server's local disk. Fine for testing; before going live set the S3_* settings (e.g. a private Supabase Storage bucket) so files aren't lost on redeploy.",
    },
    {
      name: "Quo (OpenPhone)",
      purpose: "Two-way texting with customers in the Inbox; texts for estimates, invoices and reminders.",
      status: sms.connected && sms.webhookSecret && numbers.some((n) => n.active) ? "connected" : "not_connected",
      detail: !sms.connected
        ? `Not connected. Texts are recorded in the Inbox but not delivered. To connect: in Quo go to Settings → API, create an API key and set QUO_API_KEY on the server. Then create a webhook to ${hook} for message.received and message.delivered, set QUO_WEBHOOK_SECRET to its signing secret, and add your Quo number below.`
        : !sms.webhookSecret
          ? `API key set, but incoming texts won't arrive until you create a Quo webhook to ${hook} (message.received, message.delivered) and set QUO_WEBHOOK_SECRET.`
          : !numbers.some((n) => n.active)
            ? "API key and webhook set. Add the Quo number you text from below."
            : `Connected. Webhook: ${hook}`,
    },
    { name: "Google Maps", purpose: "Address lookup, routes, distance and the canvassing map.", status: "planned", detail: "Arrives with the calendar (Phase 2) and canvassing (Phase 7)." },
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

      <QuoNumbers canManage={can(actor, "settings.manage")} numbers={numbers.map((n) => ({ id: n.id, e164: n.e164, providerNumberId: n.providerNumberId, label: n.label, active: n.active }))} />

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

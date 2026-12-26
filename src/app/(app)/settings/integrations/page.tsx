import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { formatDistanceToNow } from "date-fns";
import { requirePagePermission } from "@/server/auth/context";
import { query } from "@/server/domain/_core/command";
import { outboundEmails } from "@/server/db/schema";
import { platformEmail } from "@/server/integrations/email";
import type { OrgEmailDomain } from "@/server/integrations/email";
import { getConnection } from "@/server/integrations/credentials";
import { quoCarryOver, quoStatus } from "@/server/integrations/sms/quo-connect";
import { paymentsStatus } from "@/server/integrations/payments";
import { cardAccountFor } from "@/server/domain/payments";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { storageStatus } from "@/server/integrations/storage";
import { listNumbers } from "@/server/domain/inbox";
import { can } from "@/server/domain/_core/actor";
import { connectAiAction, disconnectAiAction } from "./actions";
import { QuoNumbers } from "./quo-numbers";
import { CallsConnect } from "./calls-connect";
import { agencyEnabled } from "@/server/domain/outbound";
import { voiceStatus } from "@/server/integrations/voice/twilio";
import { AiConnect, EmailDomain, GmailConnect, MetaAds, QuoConnect } from "./connect-panels";
import { gmailConnection, gmailOAuthConfigured } from "@/server/integrations/email/gmail-oauth";
import { RedirectButton } from "@/app/billing/redirect-button";
import { connectStripeAction } from "@/app/billing/actions";
import { connectProvider } from "@/server/integrations/payments/connect";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/misc";
import { personalAiReady } from "@/server/domain/ai";
import { aiKey } from "@/server/integrations/ai";
import { appUrl } from "@/lib/app-url";

export const metadata: Metadata = { title: "Integrations" };

type Status = "connected" | "not_connected" | "planned";

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ gmail?: string; why?: string }> }) {
  const sp = await searchParams;
  const actor = await requirePagePermission(["settings.view", "settings.integrations"]);
  const [shared, ownDomain, quo, gmail] = await Promise.all([platformEmail(), getConnection<OrgEmailDomain>(actor.organizationId, "email_domain").catch(() => null), quoStatus(actor.organizationId), gmailConnection(actor.organizationId)]);
  const manage = can(actor, "settings.integrations") || can(actor, "settings.manage");
  const carry = manage && !quo.own ? await quoCarryOver(actor.organizationId, actor.userId).catch(() => null) : null;
  const [orgRow] = await systemDb().select().from(organizations).where(eq(organizations.id, actor.organizationId));
  const cards = cardAccountFor(orgRow);
  const numbers = await listNumbers(actor);
  const calls = (await agencyEnabled(actor)) ? await voiceStatus(actor.organizationId) : null;
  const recent = await query(actor, null, (tx) =>
    tx.select().from(outboundEmails).where(eq(outboundEmails.organizationId, actor.organizationId)).orderBy(desc(outboundEmails.createdAt)).limit(20),
  );

  const items: { name: string; purpose: string; status: Status; detail: string }[] = [
    {
      name: "Stripe (card payments)",
      purpose: "Customers pay invoices by card into your own Stripe account; refunds and disputes sync back.",
      status: cards ? "connected" : "not_connected",
      detail: cards
        ? cards.account
          ? `Connected to your Stripe account ${cards.account} (${paymentsStatus().mode} mode).`
          : `Using the platform's own Stripe account (${paymentsStatus().mode} mode). Webhook: ${appUrl()}/api/webhooks/stripe`
        : "Not connected. Connect your Stripe account so customers can pay invoices by card.",
    },
    {
      name: "File storage",
      purpose: "Job photos, receipts and documents.",
      status: storageStatus().kind !== "local" ? "connected" : "not_connected",
      detail: storageStatus().kind === "s3" ? "Using an S3-compatible bucket." : storageStatus().kind === "supabase" ? "Using a private bucket in your Supabase project." : "Using the server's local disk. Fine for testing; before going live set the S3_* settings (e.g. a private Supabase Storage bucket) so files aren't lost on redeploy.",
    },
    {
      name: "Maps and address lookup",
      purpose: "Address search, the map picker, door-knocking maps and job routes.",
      status: "connected",
      detail: process.env.ESRI_API_KEY
        ? "Street maps and address lookup from OpenStreetMap; satellite photos from Esri. Nothing to set up."
        : "Street maps and address lookup from OpenStreetMap. Nothing to set up. Satellite photos are switched off right now.",
    },
  ];

  const tone = { connected: "success", not_connected: "warning", planned: "neutral" } as const;
  const label = { connected: "Connected", not_connected: "Not connected", planned: "Planned" } as const;

  return (
    <div className="space-y-5">
      <GmailConnect configured={gmailOAuthConfigured()} canManage={manage} gmail={gmail ? { email: gmail.meta.email, status: gmail.meta.status } : null} notice={sp.gmail ?? null} why={sp.why ?? null} />
      <QuoConnect carry={carry} canManage={manage} quo={{ connected: quo.connected, own: quo.own, receiving: quo.receiving, numbers: quo.meta?.numbers ?? numbers.filter((n) => n.active).length, webhookUrl: quo.meta?.webhookUrl ?? null }} />
      {calls && <CallsConnect canManage={manage} {...calls} />}
      <AiConnect canManage={manage} connected={Boolean(await aiKey(actor.organizationId))} ownKey={await personalAiReady(actor)} connect={connectAiAction} disconnect={disconnectAiAction} />
      <MetaAds canManage={manage} pixelId={orgRow.settings.metaPixelId ?? null} />
      <EmailDomain canManage={manage} sharedFrom={shared?.from ?? null} domain={ownDomain ? { domain: ownDomain.meta.domain, local: ownDomain.meta.local, status: ownDomain.meta.status, records: ownDomain.meta.records ?? [] } : null} />
      <Card>
        <CardHeader title="Other services" description="The real connection status of every other outside service." />
        <ul className="divide-y divide-border">
          {items.map((i) => (
            <li key={i.name} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-start sm:gap-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i.name}</p>
                <p className="text-small text-muted-foreground">{i.purpose}</p>
                <p className="mt-1 text-small text-subtle-foreground">{i.detail}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {i.name.startsWith("Stripe") && i.status !== "connected" && can(actor, "settings.billing") && connectProvider().isConfigured() && <RedirectButton action={connectStripeAction} variant="secondary">Connect Stripe</RedirectButton>}
                <Badge tone={tone[i.status]}>{label[i.status]}</Badge>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <QuoNumbers canManage={manage && !quo.own} numbers={numbers.map((n) => ({ id: n.id, e164: n.e164, providerNumberId: n.providerNumberId, label: n.label, active: n.active }))} />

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
                      {e.status === "not_sent" ? "Not sent" : e.status === "bounced" ? "came back" : e.status}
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

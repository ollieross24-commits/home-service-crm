import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { customerTags, getCampaign } from "@/server/domain/marketing";
import { quoStatus } from "@/server/integrations/sms/quo-connect";
import { emailStatus } from "@/server/integrations/email";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { AutoRefresh } from "@/components/crm/auto-refresh";
import { fmtTz } from "@/lib/tz-input";
import { CampaignBuilder } from "../builder";
import { LaunchPanel, StopButton } from "./launch";
import { codeWords } from "@/lib/code-words";

export const metadata: Metadata = { title: "Campaign" };
const TONE = { queued: "primary", sent: "success", failed: "danger", not_sent: "warning", skipped: undefined } as const;

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("marketing.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getCampaign(actor, id).catch(() => null);
  if (!d) notFound();
  const c = d.c;
  const connected = c.channel === "sms" ? (await quoStatus(actor.organizationId)).connected : (await emailStatus(actor.organizationId)).connected;
  const counts = d.recipients.reduce<Record<string, number>>((m, r) => ((m[r.r.status] = (m[r.r.status] ?? 0) + 1), m), {});
  return (
    <>
      <PageHeader title={c.name} description={`${c.channel === "sms" ? "Text" : "Email"} campaign, ${codeWords(c.status).toLowerCase()}${c.scheduledAt ? ` for ${fmtTz(c.scheduledAt, actor.timezone, "MMM d, h:mm a")}` : ""}`} />
      {!connected && (
        <Alert tone="warning" className="mb-4">
          {c.channel === "sms" ? "Quo isn't connected" : "Email isn't connected"}, so messages will be recorded as not sent.
        </Alert>
      )}
      {c.status === "draft" ? (
        <div className="space-y-4">
          {can(actor, "marketing.manage") && (
            <CampaignBuilder
              tags={await customerTags(actor)}
              company={actor.organizationName}
              initial={{ id: c.id, name: c.name, channel: c.channel as "sms" | "email", segment: c.segment, smsBody: c.smsBody ?? "", emailSubject: c.emailSubject ?? "", emailBody: c.emailBody ?? "" }}
            />
          )}
          {can(actor, "marketing.send") && <LaunchPanel id={c.id} canDelete={can(actor, "marketing.manage")} />}
        </div>
      ) : (
        <div className="space-y-4">
          {c.status === "sending" && <AutoRefresh seconds={5} />}
          <div className="flex flex-wrap items-center gap-2">
            {(["sent", "queued", "not_sent", "failed", "skipped"] as const).map((k) => (
              <Badge key={k} tone={TONE[k]}>
                {codeWords(k)}: {counts[k] ?? 0}
              </Badge>
            ))}
            {can(actor, "marketing.send") && (c.status === "sending" || c.status === "scheduled") && <StopButton id={c.id} />}
          </div>
          <Card>
            <CardHeader title="Message" />
            <p className="whitespace-pre-wrap px-5 py-4 text-body">{c.channel === "sms" ? `${c.smsBody} Reply STOP to opt out.` : `${c.emailSubject}\n\n${c.emailBody}`}</p>
          </Card>
          <Card>
            <CardHeader title={`Recipients · ${d.recipients.length}`} />
            <Table>
              <THead>
                <TR>
                  <TH>Customer</TH>
                  <TH className="hidden sm:table-cell">To</TH>
                  <TH className="hidden md:table-cell">Consent</TH>
                  <TH>Result</TH>
                </TR>
              </THead>
              <TBody>
                {d.recipients.map(({ r, name }) => (
                  <TR key={r.id}>
                    <TD className="font-medium">{name}</TD>
                    <TD className="hidden sm:table-cell">{r.address}</TD>
                    <TD className="hidden md:table-cell">{r.consentBasis === "express" ? "Opted in" : "Customer (implied)"}</TD>
                    <TD>
                      <Badge tone={TONE[r.status]}>{codeWords(r.status)}</Badge>
                      {r.detail && r.detail !== "sending" && <span className="ml-2 text-caption text-muted-foreground">{r.detail}</span>}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        </div>
      )}
    </>
  );
}

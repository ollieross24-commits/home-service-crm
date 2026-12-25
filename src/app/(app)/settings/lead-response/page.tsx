import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getLeadResponse, leadsWithoutRecord, recentLeadResponses } from "@/server/domain/lead-response";
import { quoStatus } from "@/server/integrations/sms/quo-connect";
import { emailProviderStatus } from "@/server/integrations/email";
import { LeadResponseForm } from "./lead-response-form";

export const metadata: Metadata = { title: "Lead response" };

export default async function LeadResponsePage() {
  const actor = await requirePagePermission(["settings.manage"]);
  const [cfg, recent, quo, unseen] = await Promise.all([getLeadResponse(actor), recentLeadResponses(actor, 12), quoStatus(actor.organizationId), leadsWithoutRecord(actor)]);
  const email = emailProviderStatus();
  return (
    <LeadResponseForm
      initial={cfg}
      canEdit={can(actor, "settings.manage")}
      textingReady={quo.connected}
      receivingCalls={quo.calls}
      quoOwn={quo.own}
      emailReady={email.connected}
      recent={recent.map((r) => ({ id: r.id, kind: r.kind, status: r.status, detail: r.detail, who: r.who ?? r.caller ?? null, at: (r.executedAt ?? r.dueAt).toISOString() }))}
      unseen={unseen.map((u) => ({ id: u.id, name: u.name, at: new Date(u.created_at).toISOString() }))}
    />
  );
}

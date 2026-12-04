import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listAutomationRuns, listAutomations, liveFlows } from "@/server/domain/automations";
import { chain, STEP_INFO, stepSummary } from "@/lib/automation-flow";
import { getOrganization } from "@/server/domain/organizations";
import { quoStatus } from "@/server/integrations/sms/quo-connect";
import { emailStatus } from "@/server/integrations/email";
import { Alert, PageHeader } from "@/components/ui/misc";
import { fmtTz } from "@/lib/tz-input";
import { RECIPE, type RecipeKey } from "@/lib/automation-recipes";
import { AutomationsView } from "./automations-view";

export const metadata: Metadata = { title: "Automations" };

export default async function AutomationsPage() {
  const actor = await requirePagePermission("automations.view");
  const [list, runs, org] = await Promise.all([listAutomations(actor), listAutomationRuns(actor), getOrganization(actor)]);
  const flows = await liveFlows(actor);
  const sms = (await quoStatus(actor.organizationId)).connected;
  const email = (await emailStatus(actor.organizationId)).connected;
  return (
    <>
      <PageHeader title="Automations" description="Reminders and follow-ups that go out on their own, one step after another. Each step is re-checked just before it runs, so a reminder is skipped if the job was moved or cancelled." />
      {(!sms || !email) && (
        <Alert tone="warning" className="mb-4" title={!sms && !email ? "Texting and email aren't connected" : !sms ? "Texting isn't connected" : "Email isn't connected"}>
          Automations will still run on schedule, but messages can&apos;t be delivered until {!sms && !email ? "Quo and email are" : !sms ? "Quo is" : "email is"} connected. Each attempt shows in the history below with the reason.{" "}
          <Link href="/settings/integrations" className="underline">
            Integrations
          </Link>
        </Alert>
      )}
      <AutomationsView
        canManage={can(actor, "automations.manage")}
        reviewLinkSet={!!org.settings.googleReviewUrl}
        automations={list
          .filter((a) => RECIPE[a.recipe as RecipeKey])
          .map((a) => {
            const f = flows.get(a.id);
            return {
              id: a.id,
              recipe: a.recipe as RecipeKey,
              enabled: a.enabled,
              hours: Math.abs(a.offsetMinutes) / 60,
              version: f?.name ?? "Version 1",
              versions: f?.count ?? 1,
              steps: f ? chain(f.flow).map((s) => ({ id: s.id, type: s.type, label: STEP_INFO[s.type].label, summary: stepSummary(s) })) : [],
            };
          })}
        runs={runs.map((r) => ({ id: r.run.id, name: r.name, status: r.run.status, detail: r.run.detail, channel: r.run.channel, due: fmtTz(r.run.dueAt, actor.timezone, "MMM d, h:mm a"), entityType: r.run.entityType, entityId: r.run.entityId }))}
      />
    </>
  );
}

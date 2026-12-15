import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getAutomation } from "@/server/domain/automations";
import { assignableMembers } from "@/server/domain/jobs";
import { getOrganization } from "@/server/domain/organizations";
import { RECIPE, type RecipeKey } from "@/lib/automation-recipes";
import { tradesOf, normalizeAudience } from "@/lib/automation-audience";
import { AudienceCard } from "./audience-card";
import { Builder } from "./builder";

export const metadata: Metadata = { title: "Automation" };

export default async function AutomationBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePagePermission("automations.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [found, org, members] = await Promise.all([getAutomation(actor, id), getOrganization(actor), assignableMembers(actor).catch(() => [])]);
  if (!found || !RECIPE[found.a.recipe as RecipeKey]) notFound();
  const r = RECIPE[found.a.recipe as RecipeKey];
  return (
    <>
      {found.a.recipe !== "new_lead_reply" && <AudienceCard id={found.a.id} initial={normalizeAudience(found.a.audience)} trades={tradesOf(org.industries)} canManage={can(actor, "automations.manage")} />}
    <Builder
      automation={{
        id: found.a.id,
        name: found.a.name,
        when: r.when,
        timing: r.timing,
        enabled: found.a.enabled,
        hours: Math.abs(found.a.offsetMinutes) / 60,
        activeVersionId: found.a.activeVersionId ?? found.versions[0]?.id ?? "",
        promotional: r.promotional,
        fields: r.fields,
      }}
      versions={found.versions.map((v) => ({ id: v.id, name: v.name, flow: v.flow }))}
      members={members.map((m) => ({ userId: m.userId, name: m.name }))}
      company={actor.organizationName}
      canManage={can(actor, "automations.manage")}
      warning={found.a.recipe === "review_request" && !org.settings.googleReviewUrl ? "Add your Google review link under Settings → Operations first. Review requests are skipped without it." : null}
    />
    </>
  );
}

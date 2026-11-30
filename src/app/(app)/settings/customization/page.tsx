import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listLeadSources, listStages } from "@/server/domain/leads";
import { listCustomFields } from "@/server/domain/custom-fields";
import { listChecklistTemplates, listJobIndicators, listServices } from "@/server/domain/pricebook";
import { Customization } from "./customization";

export const metadata: Metadata = { title: "Fields & pipeline" };

export default async function CustomizationPage() {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const [sources, stages, cf1, cf2, cf3, checklists, indicators, services] = await Promise.all([
    listLeadSources(actor, true),
    listStages(actor),
    listCustomFields(actor, "customer", true),
    listCustomFields(actor, "lead", true),
    listCustomFields(actor, "job", true),
    listChecklistTemplates(actor),
    listJobIndicators(actor),
    listServices(actor),
  ]);
  return (
    <Customization
      canEdit={can(actor, "settings.manage")}
      sources={sources.map((s) => ({ id: s.id, name: s.name, active: s.active, isSystem: s.isSystem }))}
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color, kind: s.kind }))}
      fields={[...cf1, ...cf2, ...cf3].map((f) => ({ id: f.id, entity: f.entity, label: f.label, type: f.type, options: f.options, required: f.required, active: f.active }))}
      checklists={checklists.map((c) => ({ id: c.id, name: c.name, items: c.items, serviceId: c.serviceId, active: c.active }))}
      indicators={indicators.map((i) => ({ id: i.id, name: i.name, color: i.color, active: i.active }))}
      services={services.map((s) => ({ id: s.id, name: s.name }))}
    />
  );
}

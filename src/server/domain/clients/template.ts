import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import {
  agreementTemplates,
  automations,
  automationVersions,
  checklistTemplates,
  customFieldDefinitions,
  jobIndicators,
  leadSources,
  leadStages,
  messageTemplates,
  organizations,
  planTemplates,
  serviceCategories,
  services,
  webForms,
  type OrgSettings,
  type PlanTemplateItem,
} from "@/server/db/schema";
import type { TemplateData } from "@/lib/client-templates";
import { generateToken } from "@/server/auth/tokens";

/**
 * Copies how a business is set up, and loads it into another one. Only setup is copied. Customers, jobs, money, team,
 * keys, links and phone numbers never are, and neither is anything that would start sending messages.
 */

/** Settings that are about how work runs. Everything else in settings belongs to one business (links, keys, goals, terms of payment). */
const SETTINGS = ["bookingIntervalMinutes", "minJobPriceCents", "minJobDurationMinutes", "defaultTravelBufferMinutes", "invoiceDueDays", "estimateValidDays", "minBookingNoticeHours", "onlineWindowMinutes", "onlineMaxPerDay", "chargeTax", "rebookDays", "weather", "lighting", "bins", "detailing", "roleMenus"] as const satisfies readonly (keyof OrgSettings)[];

export async function readTemplate(tx: Tx, orgId: string): Promise<TemplateData> {
  const [[org], cats, svc, lists, inds, stages, sources, fields, replies, agr, plans, forms, autos] = [
    await tx.select({ hours: organizations.businessHours, settings: organizations.settings }).from(organizations).where(eq(organizations.id, orgId)),
    await tx.select().from(serviceCategories).where(eq(serviceCategories.organizationId, orgId)).orderBy(asc(serviceCategories.sortOrder)),
    await tx.select().from(services).where(and(eq(services.organizationId, orgId), eq(services.active, true))).orderBy(asc(services.sortOrder), asc(services.name)),
    await tx.select().from(checklistTemplates).where(and(eq(checklistTemplates.organizationId, orgId), eq(checklistTemplates.active, true))),
    await tx.select().from(jobIndicators).where(and(eq(jobIndicators.organizationId, orgId), eq(jobIndicators.active, true))).orderBy(asc(jobIndicators.sortOrder)),
    await tx.select().from(leadStages).where(eq(leadStages.organizationId, orgId)).orderBy(asc(leadStages.sortOrder)),
    await tx.select().from(leadSources).where(and(eq(leadSources.organizationId, orgId), eq(leadSources.active, true))).orderBy(asc(leadSources.sortOrder)),
    await tx.select().from(customFieldDefinitions).where(and(eq(customFieldDefinitions.organizationId, orgId), eq(customFieldDefinitions.active, true))).orderBy(asc(customFieldDefinitions.sortOrder)),
    await tx.select().from(messageTemplates).where(eq(messageTemplates.organizationId, orgId)).orderBy(asc(messageTemplates.name)),
    await tx.select().from(agreementTemplates).where(and(eq(agreementTemplates.organizationId, orgId), eq(agreementTemplates.active, true))),
    await tx.select().from(planTemplates).where(and(eq(planTemplates.organizationId, orgId), isNull(planTemplates.archivedAt))),
    await tx.select().from(webForms).where(and(eq(webForms.organizationId, orgId), eq(webForms.active, true))),
    await tx.select({ a: automations, flow: automationVersions.flow }).from(automations).leftJoin(automationVersions, eq(automationVersions.id, automations.activeVersionId)).where(eq(automations.organizationId, orgId)),
  ];
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const svcName = new Map(svc.map((s) => [s.id, s.name]));
  const agrName = new Map(agr.map((a) => [a.id, a.name]));
  return {
    v: 1,
    services: svc.map((s) => ({ category: s.categoryId ? (catName.get(s.categoryId) ?? null) : null, name: s.name, description: s.description, unit: s.unit, priceCents: s.defaultPriceCents, minutes: s.defaultDurationMinutes, color: s.color, taxable: s.taxable })),
    checklists: lists.map((l) => ({ name: l.name, items: l.items, service: l.serviceId ? (svcName.get(l.serviceId) ?? null) : null })),
    indicators: inds.map((i) => ({ name: i.name, color: i.color })),
    stages: stages.map((s) => ({ name: s.name, kind: s.kind, color: s.color })),
    sources: sources.map((s) => ({ key: s.key, name: s.name })),
    fields: fields.map((f) => ({ entity: f.entity, key: f.key, label: f.label, type: f.type, options: f.options, required: f.required })),
    replies: replies.map((r) => ({ name: r.name, body: r.body })),
    agreements: agr.map((a) => ({ name: a.name, body: a.body, kind: a.kind, isDefault: a.isDefault })),
    plans: plans.map((p) => ({
      name: p.name,
      description: p.description,
      frequency: p.frequency,
      customEvery: p.customEvery,
      customUnit: p.customUnit,
      termMonths: p.termMonths,
      discountPercent: p.discountPercent,
      billing: p.billing,
      autoRenew: p.autoRenew,
      renewalNoticeDays: p.renewalNoticeDays,
      notes: p.notes,
      agreement: p.agreementTemplateId ? (agrName.get(p.agreementTemplateId) ?? null) : null,
      items: p.items.map((i) => ({ ...i, serviceId: null, service: i.serviceId ? (svcName.get(i.serviceId) ?? null) : null })),
    })),
    // Where a form sends people afterwards is the first business's website, so it stays behind.
    forms: forms.map((f) => ({ name: f.name, fields: f.fields, settings: { ...f.settings, redirectUrl: undefined } })),
    automations: autos.map(({ a, flow }) => ({
      recipe: a.recipe,
      name: a.name,
      offsetMinutes: a.offsetMinutes,
      channel: a.channel,
      sms: a.smsTemplate,
      emailSubject: a.emailSubject,
      email: a.emailTemplate,
      audience: a.audience,
      flow: flow ? { ...flow, steps: flow.steps.map((s) => (s.type === "create_task" ? { ...s, config: { ...s.config, assigneeId: null } } : s)) } : null,
    })),
    hours: org?.hours ?? null,
    settings: Object.fromEntries(SETTINGS.filter((k) => org?.settings[k] !== undefined).map((k) => [k, org!.settings[k]])),
  };
}

type Row<T extends { $inferInsert: unknown }> = T["$inferInsert"];

/**
 * Loads a template. "fresh" is for a business nobody has used yet: its starter list of services and stages makes way for
 * the template's. "add" only fills in what's missing by name and never changes or removes anything already there.
 * Automations always arrive switched off.
 */
export async function loadTemplate(tx: Tx, orgId: string, d: TemplateData, mode: "fresh" | "add") {
  const organizationId = orgId;
  const added: Record<string, number> = {};
  const missing = <T extends { name: string }>(rows: T[], have: { name: string }[]) => {
    const names = new Set(have.map((h) => h.name.trim().toLowerCase()));
    return rows.filter((r) => !names.has(r.name.trim().toLowerCase()) && names.add(r.name.trim().toLowerCase()));
  };

  if (mode === "fresh") {
    if (d.services.length) {
      await tx.delete(checklistTemplates).where(eq(checklistTemplates.organizationId, orgId));
      await tx.delete(services).where(eq(services.organizationId, orgId));
      await tx.delete(serviceCategories).where(eq(serviceCategories.organizationId, orgId));
    }
    if (d.stages.length) await tx.delete(leadStages).where(eq(leadStages.organizationId, orgId));
    if (d.indicators.length) await tx.delete(jobIndicators).where(eq(jobIndicators.organizationId, orgId));
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, orgId));
    await tx
      .update(organizations)
      .set({ ...(d.hours ? { businessHours: d.hours as Row<typeof organizations>["businessHours"] } : {}), settings: { ...org!.settings, ...(d.settings as Partial<OrgSettings>) } })
      .where(eq(organizations.id, orgId));
  }

  // Services, their categories and checklists.
  const newServices = missing(d.services, await tx.select({ name: services.name }).from(services).where(eq(services.organizationId, orgId)));
  const cats = [...new Set(newServices.map((s) => s.category).filter((c): c is string => !!c))];
  if (cats.length) await tx.insert(serviceCategories).values(cats.map((name, i) => ({ organizationId, name, sortOrder: i }))).onConflictDoNothing();
  const catId = new Map((await tx.select({ id: serviceCategories.id, name: serviceCategories.name }).from(serviceCategories).where(eq(serviceCategories.organizationId, orgId))).map((c) => [c.name, c.id]));
  if (newServices.length)
    await tx.insert(services).values(
      newServices.map((s, i) => ({ organizationId, categoryId: s.category ? (catId.get(s.category) ?? null) : null, name: s.name, description: s.description, unit: s.unit as Row<typeof services>["unit"], defaultPriceCents: s.priceCents, defaultDurationMinutes: s.minutes, color: s.color, taxable: s.taxable, sortOrder: i })),
    );
  added.services = newServices.length;
  const svcId = new Map((await tx.select({ id: services.id, name: services.name }).from(services).where(eq(services.organizationId, orgId))).map((s) => [s.name, s.id]));
  const lists = missing(d.checklists, await tx.select({ name: checklistTemplates.name }).from(checklistTemplates).where(eq(checklistTemplates.organizationId, orgId)));
  if (lists.length) await tx.insert(checklistTemplates).values(lists.map((l) => ({ organizationId, name: l.name, items: l.items, serviceId: l.service ? (svcId.get(l.service) ?? null) : null })));
  added.checklists = lists.length;

  const inds = missing(d.indicators, await tx.select({ name: jobIndicators.name }).from(jobIndicators).where(eq(jobIndicators.organizationId, orgId)));
  if (inds.length) await tx.insert(jobIndicators).values(inds.map((x, i) => ({ organizationId, ...x, sortOrder: i })));

  // Stages only load into an unused business: a second set would split a pipeline that has leads in it.
  if (mode === "fresh" && d.stages.length) await tx.insert(leadStages).values(d.stages.map((s, i) => ({ organizationId, ...s, sortOrder: i })));
  if (d.sources.length) await tx.insert(leadSources).values(d.sources.map((s, i) => ({ organizationId, ...s, sortOrder: 20 + i }))).onConflictDoNothing();
  if (d.fields.length) {
    const rows = await tx
      .insert(customFieldDefinitions)
      .values(d.fields.map((f, i) => ({ organizationId, ...f, type: f.type as Row<typeof customFieldDefinitions>["type"], sortOrder: i })))
      .onConflictDoNothing()
      .returning({ id: customFieldDefinitions.id });
    added.fields = rows.length;
  }

  const replies = missing(d.replies, await tx.select({ name: messageTemplates.name }).from(messageTemplates).where(eq(messageTemplates.organizationId, orgId)));
  if (replies.length) await tx.insert(messageTemplates).values(replies.map((r) => ({ organizationId, ...r })));
  added.replies = replies.length;

  const agr = missing(d.agreements, await tx.select({ name: agreementTemplates.name }).from(agreementTemplates).where(eq(agreementTemplates.organizationId, orgId)));
  if (agr.length) await tx.insert(agreementTemplates).values(agr.map((a) => ({ organizationId, ...a, isDefault: mode === "fresh" && a.isDefault })));
  added.agreements = agr.length;
  const agrId = new Map((await tx.select({ id: agreementTemplates.id, name: agreementTemplates.name }).from(agreementTemplates).where(eq(agreementTemplates.organizationId, orgId))).map((a) => [a.name, a.id]));

  type TPlan = Omit<Row<typeof planTemplates>, "organizationId" | "items"> & { agreement: string | null; items: (PlanTemplateItem & { service: string | null })[] };
  const plans = missing(d.plans as unknown as TPlan[], await tx.select({ name: planTemplates.name }).from(planTemplates).where(eq(planTemplates.organizationId, orgId)));
  if (plans.length)
    await tx.insert(planTemplates).values(
      plans.map(({ agreement, items, ...p }) => ({ ...p, organizationId, agreementTemplateId: agreement ? (agrId.get(agreement) ?? null) : null, items: items.map(({ service, ...i }) => ({ ...i, serviceId: service ? (svcId.get(service) ?? null) : null })) })),
    );
  added.plans = plans.length;

  const forms = missing(d.forms, await tx.select({ name: webForms.name }).from(webForms).where(eq(webForms.organizationId, orgId)));
  if (forms.length)
    await tx.insert(webForms).values(forms.map((f) => ({ organizationId, name: f.name, publicId: generateToken().slice(0, 16), fields: f.fields as Row<typeof webForms>["fields"], settings: f.settings as Row<typeof webForms>["settings"] })));
  added.forms = forms.length;

  // One automation per recipe. One the business already has is left as it is.
  if (d.automations.length) {
    const have = await tx.select({ recipe: automations.recipe }).from(automations).where(and(eq(automations.organizationId, orgId), inArray(automations.recipe, d.automations.map((a) => a.recipe))));
    const fresh = d.automations.filter((a) => !have.some((h) => h.recipe === a.recipe));
    for (const a of fresh) {
      const [row] = await tx
        .insert(automations)
        .values({ organizationId, recipe: a.recipe, name: a.name, enabled: false, offsetMinutes: a.offsetMinutes, channel: a.channel, smsTemplate: a.sms, emailSubject: a.emailSubject, emailTemplate: a.email, audience: a.audience as Row<typeof automations>["audience"] })
        .returning({ id: automations.id });
      if (!a.flow) continue;
      const [v] = await tx.insert(automationVersions).values({ organizationId, automationId: row.id, name: "Version 1", flow: a.flow }).returning({ id: automationVersions.id });
      await tx.update(automations).set({ activeVersionId: v.id }).where(eq(automations.id, row.id));
    }
    added.automations = fresh.length;
  }
  return added;
}

"use server";
import { requireActor } from "@/server/auth/context";
import { upsertCategory, upsertChecklistTemplate, upsertJobIndicator, upsertService } from "@/server/domain/pricebook";
import { upsertLeadSource, upsertStage } from "@/server/domain/leads";
import { upsertCustomField } from "@/server/domain/custom-fields";
import { archiveCrew, upsertCrew } from "@/server/domain/jobs";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveServiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    return fromResult(
      await upsertService(await requireActor(), {
        id: (o.id as string) || undefined,
        name: String(o.name ?? ""),
        description: String(o.description ?? ""),
        categoryId: String(o.categoryId ?? ""),
        unit: (o.unit as "flat") ?? "flat",
        defaultPrice: String(o.defaultPrice ?? "0"),
        defaultDurationMinutes: String(o.defaultDurationMinutes ?? "60") as never,
        color: (o.color as string) || null,
        taxable: o.taxable === true,
        taxRateId: String(o.taxRateId ?? ""),
        active: o.active === true,
      }),
      "Service saved",
      "/settings/pricebook",
    );
  });
}

export async function saveCategoryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => fromResult(await upsertCategory(await requireActor(), { name: String(fd.get("name") ?? "") }), "Category added", "/settings/pricebook"));
}

export async function saveSourceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    return fromResult(await upsertLeadSource(await requireActor(), { id: (o.id as string) || undefined, name: String(o.name ?? ""), active: o.active !== false }), "Lead source saved", "/settings/customization");
  });
}

export async function toggleSourceAction(id: string, name: string, active: boolean) {
  return fromResult(await upsertLeadSource(await requireActor(), { id, name, active }), active ? "Enabled" : "Hidden", "/settings/customization");
}

export async function saveStageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(await upsertStage(await requireActor(), { id: o.id || undefined, name: o.name, color: o.color, kind: (o.kind as "open") || "open" }), "Stage saved", "/settings/customization");
  });
}

export async function saveFieldAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const options = String(o.options ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    return fromResult(
      await upsertCustomField(await requireActor(), { id: (o.id as string) || undefined, entity: o.entity as "customer", label: String(o.label ?? ""), type: o.type as "text", options, required: o.required === true, active: o.active !== false }),
      "Field saved",
      "/settings/customization",
    );
  });
}

export async function saveChecklistAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const items = String(o.items ?? "")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
    return fromResult(
      await upsertChecklistTemplate(await requireActor(), { id: (o.id as string) || undefined, name: String(o.name ?? ""), items, serviceId: String(o.serviceId ?? ""), active: o.active !== false }),
      "Checklist saved",
      "/settings/customization",
    );
  });
}

export async function saveIndicatorAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    return fromResult(await upsertJobIndicator(await requireActor(), { id: (o.id as string) || undefined, name: String(o.name ?? ""), color: String(o.color ?? "#f59e0b"), active: o.active !== false }), "Indicator saved", "/settings/customization");
  });
}

export async function saveCrewAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd);
    const memberIds = ([] as unknown[]).concat(o.memberIds ?? []).map(String);
    return fromResult(
      await upsertCrew(await requireActor(), { id: (o.id as string) || undefined, name: String(o.name ?? ""), color: String(o.color ?? "#0e7490"), memberIds, leadId: String(o.leadId ?? "") }),
      "Crew saved",
      "/team",
    );
  });
}

export async function archiveCrewAction(id: string) {
  return fromResult(await archiveCrew(await requireActor(), { id }), "Crew removed", "/team");
}

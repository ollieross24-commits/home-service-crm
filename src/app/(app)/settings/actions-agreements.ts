"use server";
import { requireActor } from "@/server/auth/context";
import { saveTemplate } from "@/server/domain/plans";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveTemplateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    return fromResult(await saveTemplate(await requireActor(), { id: (o.id as string) || undefined, name: String(o.name ?? ""), body: String(o.body ?? ""), isDefault: o.isDefault === true }), "Template saved", "/settings/agreements");
  });
}

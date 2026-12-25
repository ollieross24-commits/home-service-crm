"use server";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { aiStart, copyForm, defaultFormFields, deleteForm, landingStart, saveForm } from "@/server/domain/forms";
import { fromResult } from "@/server/actions/run";
import type { FormField, FormSettings } from "@/server/db/schema";

export async function createFormAction() {
  const actor = await requireActor();
  const r = await saveForm(actor, { name: "Request a quote", fields: await defaultFormFields(actor), settings: { title: "Request a free quote", submitLabel: "Request my quote", sourceKey: "website", askConsent: true } });
  if (r.ok) redirect(`/settings/forms/${r.data.id}`);
  return fromResult(r);
}

/** An ad landing page: one drawn by Squall, or one the owner's own AI designs. */
export async function createLandingAction(by: "squall" | "ai") {
  const actor = await requireActor();
  const r = await saveForm(actor, by === "ai" ? aiStart() : await landingStart(actor));
  if (r.ok) redirect(`/settings/forms/${r.data.id}`);
  return fromResult(r);
}

export async function copyFormAction(id: string) {
  const r = await copyForm(await requireActor(), { id });
  if (r.ok) redirect(`/settings/forms/${r.data.id}`);
  return fromResult(r);
}

export async function saveFormAction(input: { id: string; name: string; fields: FormField[]; settings: FormSettings; active: boolean }) {
  return fromResult(await saveForm(await requireActor(), input), "Form saved", ["/settings/forms", `/settings/forms/${input.id}`]);
}

export async function deleteFormAction(id: string) {
  const r = await deleteForm(await requireActor(), { id });
  if (r.ok) redirect("/settings/forms");
  return fromResult(r);
}

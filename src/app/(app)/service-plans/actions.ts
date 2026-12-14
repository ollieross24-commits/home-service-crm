"use server";
import { isPlatformOwner } from "@/server/domain/platform";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import {
  activatePlanOffline,
  startPlanWithoutAgreement,
  cancelPlan,
  createPlan,
  emailPlanForSignature,
  preparePlanForSignature,
  signPlanInPerson,
  setPlanAgreementOptions,
  skipVisit,
  updatePlan,
} from "@/server/domain/plans";
import { fromResult } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import {
  archivePlanTemplate,
  savePlanTemplate,
} from "@/server/domain/plans/templates";

export type PlanPayload = {
  id?: string;
  customerId: string;
  addressId: string | null;
  name: string;
  frequency: string;
  customEvery: number | null;
  customUnit: string | null;
  startDate: string;
  termMonths: number;
  items: unknown[];
  discountPercent: number;
  discountType?: "percent" | "amount";
  discountAmountCents?: number;
  visitPrices?: Record<string, number>;
  billing: "per_visit" | "upfront";
  autoRenew: boolean;
  renewalNoticeDays: number;
  notes: string;
};

export async function savePlanAction(
  p: PlanPayload & { send?: boolean },
): Promise<ActionState> {
  const actor = await requireActor();
  const { send, ...plan } = p;
  const res = plan.id
    ? await updatePlan(actor, { ...(plan as object), id: plan.id } as never)
    : await createPlan(actor, plan as never);
  if (!res.ok) return fromResult(res);
  const id = plan.id ?? (res.data as { id: string }).id;
  let sent = "";
  if (send) {
    // Emails the agreement when email is connected; otherwise the plan page shows the signing link to text or copy.
    const r = await emailPlanForSignature(actor, id);
    sent = r.ok
      ? "?sent=1"
      : `?sent=0&why=${encodeURIComponent(r.message ?? "")}`;
  }
  revalidatePath(`/service-plans/${id}`);
  redirect(`/service-plans/${id}${sent}`);
}

export type TemplatePayload = Omit<
  PlanPayload,
  "customerId" | "addressId" | "startDate" | "id"
> & { id?: string; description: string };

export async function saveTemplateAction(
  p: TemplatePayload,
): Promise<ActionState> {
  const res = await savePlanTemplate(await requireActor(), p as never);
  if (!res.ok) return fromResult(res);
  revalidatePath("/service-plans");
  redirect("/service-plans?status=templates");
}

export async function archiveTemplateAction(id: string) {
  return fromResult(
    await archivePlanTemplate(await requireActor(), { id }),
    "Template removed",
    "/service-plans",
  );
}

export async function sendPlanAction(id: string) {
  const r = await emailPlanForSignature(await requireActor(), id);
  revalidatePath(`/service-plans/${id}`);
  return { ok: r.ok, message: r.message, url: r.url };
}

export async function prepareLinkAction(id: string) {
  const r = await preparePlanForSignature(await requireActor(), {
    id,
    templateId: null,
  });
  revalidatePath(`/service-plans/${id}`);
  return r.ok
    ? { ok: true as const, url: r.data.url }
    : { ok: false as const, message: r.error.message };
}

export async function offlineAction(id: string) {
  return fromResult(
    await activatePlanOffline(await requireActor(), { id, confirm: true }),
    "Plan activated",
    `/service-plans/${id}`,
  );
}

/** Only for the Squall owner's own business: starting plans that were agreed before Squall, with nothing on file. */
export async function startWithoutAgreementAction(id: string) {
  const actor = await requireActor();
  if (!(await isPlatformOwner(actor))) return { ok: false as const, message: "Only the Squall owner can do that." };
  return fromResult(
    await startPlanWithoutAgreement(actor, { id, confirm: true }),
    "Plan started. Nothing was sent to the customer.",
    `/service-plans/${id}`,
  );
}

export async function cancelPlanAction(id: string, reason: string) {
  const res = await cancelPlan(await requireActor(), { id, reason });
  return fromResult(
    res,
    res.ok
      ? `Plan cancelled${res.data.cancelledJobs ? ` and ${res.data.cancelledJobs} upcoming job(s) cancelled` : ""}`
      : undefined,
    `/service-plans/${id}`,
  );
}

export async function skipVisitAction(planId: string, visitId: string) {
  return fromResult(
    await skipVisit(await requireActor(), { visitId }),
    "Visit skipped",
    `/service-plans/${planId}`,
  );
}

export async function signPlanInPersonAction(
  id: string,
  input: { signerName: string; signatureImage: string; agree: boolean },
): Promise<ActionState> {
  return fromResult(
    await signPlanInPerson(await requireActor(), { id, ...input } as never),
    "Signed",
    [`/service-plans/${id}`, "/service-plans"],
  );
}

export async function saveAgreementOptionsAction(id: string, options: Record<string, boolean>) {
  return fromResult(
    await setPlanAgreementOptions(await requireActor(), { id, options }),
    "Agreement updated",
    `/service-plans/${id}`,
  );
}

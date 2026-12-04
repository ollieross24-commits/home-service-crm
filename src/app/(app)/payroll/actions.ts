"use server";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { addAdjustment, approvePayRun, createPayRun, markStubPaid, recalculatePayRun, recordRemittance, saveRuleSet, verifyRuleSet } from "@/server/domain/payroll";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import { setPay } from "@/server/domain/people";
import { parseMoneyToCents } from "@/lib/money";
import type { ActionState } from "@/lib/action-state";

export async function createRunAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id: string | undefined;
  const st = await safeAction(async () => {
    const r = await createPayRun(await requireActor(), formObject(fd) as never);
    if (r.ok) id = r.data.id;
    return fromResult(r, "Pay run created", "/payroll");
  });
  if (id) redirect(`/payroll/${id}`);
  return st;
}

export async function recalcAction(id: string) {
  return fromResult(await recalculatePayRun(await requireActor(), { id }), "Recalculated", `/payroll/${id}`);
}

export async function approveRunAction(id: string) {
  return fromResult(await approvePayRun(await requireActor(), { id }), "Pay run approved", [`/payroll/${id}`, "/payroll"]);
}

export async function adjustmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const res = await addAdjustment(await requireActor(), { payRunId: String(o.payRunId), userId: String(o.userId), description: String(o.description ?? ""), amount: String(o.amount ?? ""), taxable: o.taxable === true });
    return fromResult(res, "Adjustment added", `/payroll/${o.payRunId}`);
  });
}

export async function markPaidAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(await markStubPaid(await requireActor(), o as never), "Payment recorded", [`/payroll/${o.runId}`, "/payroll", "/dashboard"]);
  });
}

export async function remittanceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const cents = parseMoneyToCents(o.amount);
    return fromResult(await recordRemittance(await requireActor(), { period: o.period, amountCents: cents ?? 0, remittedOn: o.remittedOn, reference: o.reference }), "Remittance recorded", "/payroll");
  });
}

const PART_KEYS = { CA: ["federal", "cpp", "ei"], PROV: ["provincial"] } as const;

export async function saveRuleSetAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    let parameters: Record<string, unknown>;
    try {
      parameters = JSON.parse(o.parameters || "{}");
    } catch (e) {
      return { ok: false, message: "The parameters aren't valid JSON", fieldErrors: { parameters: [e instanceof Error ? e.message : "Invalid JSON"] }, at: Date.now() };
    }
    const keys = String(o.jurisdiction).toUpperCase() === "CA" ? PART_KEYS.CA : PART_KEYS.PROV;
    const missing = keys.filter((k) => !parameters[k] || typeof parameters[k] !== "object");
    if (missing.length) return { ok: false, message: `Missing section: ${missing.join(", ")}`, fieldErrors: { parameters: [`Needs ${keys.join(", ")}`] }, at: Date.now() };
    const res = await saveRuleSet(await requireActor(), { id: o.id || undefined, jurisdiction: o.jurisdiction, effectiveFrom: o.effectiveFrom, edition: o.edition, parameters, sourceUrl: o.sourceUrl });
    return fromResult(res, "Rule set saved — verify it before running payroll", "/payroll");
  });
}

export async function verifyRuleSetAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    if (o.confirm !== true) return { ok: false, message: "Confirm you checked these numbers against the CRA guide", at: Date.now() };
    return fromResult(await verifyRuleSet(await requireActor(), { id: String(o.id), confirm: o.confirm === true } as never), "Rule set verified", "/payroll");
  });
}

export async function setPayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    return fromResult(await setPay(await requireActor(), o as never), "Pay saved", ["/payroll", `/team/${o.userId}`]);
  });
}

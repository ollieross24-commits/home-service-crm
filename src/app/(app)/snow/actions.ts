"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { addSnowClient, billSeasonFee, billSnowVisits, removeSnowClient, runSnowRun, updateSnowClient } from "@/server/domain/snow";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

type ClientForm = { contract: "per_visit" | "seasonal"; price: string; what: string; minutes: number };

export async function addSnowClientAction(customerId: string, f: ClientForm): Promise<ActionState> {
  return safeAction(async () => fromResult(await addSnowClient(await requireActor(), { customerId, ...f }), "Added to the snow list", "/snow"));
}

export async function updateSnowClientAction(id: string, f: ClientForm & { active: boolean }): Promise<ActionState> {
  return safeAction(async () => fromResult(await updateSnowClient(await requireActor(), { id, ...f }), "Saved", "/snow"));
}

export async function removeSnowClientAction(id: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await removeSnowClient(await requireActor(), { id }), "Removed", "/snow"));
}

export async function startRunAction(date: string, startTime: string, assigneeIds: string[], note: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await runSnowRun(await requireActor(), { date, startTime, assigneeIds, note });
    if (!r.ok) return { ok: false, message: r.message, at: Date.now() };
    revalidatePath("/snow");
    const bits = [r.created ? `${r.created} walk${r.created === 1 ? "" : "s"} planned` : "Nothing new to plan", r.skipped ? `${r.skipped} already on this day` : null, r.problems.length ? `${r.problems.length} problem${r.problems.length === 1 ? "" : "s"}: ${r.problems[0]}` : null].filter(Boolean);
    return { ok: r.problems.length === 0 || r.created > 0, message: bits.join(". "), at: Date.now() };
  });
}

export async function billVisitsAction(email: boolean): Promise<ActionState> {
  return safeAction(async () => {
    const r = await billSnowVisits(await requireActor(), email);
    revalidatePath("/snow");
    revalidatePath("/invoices");
    if (!r.created && !r.problems.length) return { ok: true, message: "Nothing to bill: every cleared visit is already invoiced.", at: Date.now() };
    const msg = `${r.created} invoice${r.created === 1 ? "" : "s"} made${email ? `, ${r.emailed} emailed` : ", none emailed"}${r.problems.length ? `. ${r.problems.length} problem${r.problems.length === 1 ? "" : "s"}: ${r.problems[0]}` : ""}`;
    return { ok: r.created > 0, message: msg, at: Date.now() };
  });
}

export async function billSeasonAction(clientId: string, day: string, email: boolean): Promise<ActionState> {
  return safeAction(async () => {
    const r = await billSeasonFee(await requireActor(), clientId, day, email);
    revalidatePath("/snow");
    revalidatePath("/invoices");
    return r.ok ? { ok: true, message: `Season ${r.season} invoiced${email ? (r.emailed ? " and emailed" : ", but the email didn't send") : ", not emailed"}`, at: Date.now() } : { ok: false, message: r.message, at: Date.now() };
  });
}

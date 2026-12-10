"use server";
import { requireActor } from "@/server/auth/context";
import { hideFromDue, setRebookDefault, showInDue } from "@/server/domain/rebook";
import { fromResult } from "@/server/actions/run";

const PATHS = ["/customers/due", "/dashboard"];

export async function hideFromDueAction(customerId: string, months: 1 | 3 | 6 | "never") {
  const res = await hideFromDue(await requireActor(), { customerId, months });
  const message = res.ok ? (months === "never" ? `${res.data.name} won't show here again.` : `${res.data.name} is snoozed for ${months === 1 ? "a month" : `${months} months`}.`) : undefined;
  return fromResult(res, message, PATHS);
}

export async function showInDueAction(customerId: string) {
  const res = await showInDue(await requireActor(), { customerId });
  return fromResult(res, res.ok ? `${res.data.name} is back on the list.` : undefined, PATHS);
}

export async function setRebookDefaultAction(days: number) {
  return fromResult(await setRebookDefault(await requireActor(), { days }), "Saved.", PATHS);
}

"use server";
import { submitMachineReport } from "@/server/domain/vending";
import { clientIp } from "@/server/security/rate-limit";
import { formObject } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function reportAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const o = formObject(fd);
  const r = await submitMachineReport(String(o.token ?? ""), o, { ip: await clientIp() });
  return r.ok ? { ok: true, message: "Sent", at: Date.now() } : { ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors, at: Date.now() };
}

"use server";
import { submitQuoteRequest } from "@/server/domain/quote-form";
import { clientIp } from "@/server/security/rate-limit";
import { formObject } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function submitQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const o = formObject(fd);
  const r = await submitQuoteRequest(String(o.slug ?? ""), o, { ip: await clientIp() });
  return r.ok ? { ok: true, message: "Request sent", at: Date.now() } : { ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors, at: Date.now() };
}

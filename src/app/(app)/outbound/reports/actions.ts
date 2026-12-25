"use server";
import { requireActor } from "@/server/auth/context";
import { sendReportNow, setReportMail } from "@/server/domain/outbound";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";
import type { MailEvery } from "@/lib/outbound-reports";

export async function setReportMailAction(every: MailEvery | null): Promise<ActionState> {
  return safeAction(async () => fromResult(await setReportMail(await requireActor(), { every }), every ? "You'll get it by email" : "Report email turned off", "/outbound/reports"));
}
export async function sendReportNowAction(): Promise<ActionState> {
  return safeAction(async () => {
    await sendReportNow(await requireActor());
    return { ok: true, message: "Sent. Check your email.", at: Date.now() };
  });
}

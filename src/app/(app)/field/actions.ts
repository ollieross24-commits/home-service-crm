"use server";
import { requireActor } from "@/server/auth/context";
import { getJob } from "@/server/domain/jobs";
import { sendSms } from "@/server/domain/inbox";
import { fromResult, safeAction } from "@/server/actions/run";
import { onMyWayMessage } from "@/lib/on-my-way";

/**
 * Texts the customer "on my way" (or "running late") from the business's Quo number, so replies land in the inbox.
 * Only runs when the crew member taps the button. The text is built here from the job, not taken from the browser.
 */
export async function sendOnMyWayAction(jobId: string, late: boolean, etaMinutes: number | null) {
  return safeAction(async () => {
    const actor = await requireActor();
    const { job, customer, address } = await getJob(actor, jobId);
    const eta = etaMinutes && Number.isFinite(etaMinutes) ? Math.min(Math.max(Math.round(etaMinutes), 5), 240) : null;
    const line = address ? [address.line1, address.city].filter(Boolean).join(", ") : null;
    const body = onMyWayMessage({ customerName: customer.displayName, techName: actor.userName, company: actor.organizationName, address: line, etaMinutes: eta, late });
    const res = await sendSms(actor, { customerId: job.customerId, body, category: late ? "running_late" : "on_my_way" });
    if (!res.ok) return fromResult(res);
    if (res.data.status === "not_sent" || res.data.status === "failed") return { ok: false, message: res.data.error ?? "The text did not send.", at: Date.now() };
    return { ok: true, message: late ? "Told them you're running late" : "Texted: on my way", at: Date.now() };
  });
}

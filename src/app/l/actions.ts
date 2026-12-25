"use server";
import { formStarted, submitPage } from "@/server/domain/outbound/pages";
import { cleanSource, onPhone } from "@/lib/page-numbers";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { viaCode } from "@/server/security/affiliate-cookie";
import { clientIp, rateLimit, userAgent } from "@/server/security/rate-limit";
import { ROBOT } from "@/server/visits";
import type { ActionState } from "@/lib/action-state";

/** A visitor sends in a form. Anyone can call this, so it's limited per visitor and per page. */
export async function submitPageAction(slug: string, v: Parameters<typeof submitPage>[1] & { site?: string }): Promise<ActionState> {
  return safeAction(async () => {
    // Only a robot fills in the hidden box.
    if (v?.site) return { ok: true, at: Date.now(), data: { thanks: { title: "Thanks, we got it", body: "" } } };
    const ip = (await clientIp()) ?? "none";
    if (!(await rateLimit(`page:${ip}`, 10, 3600)) || !(await rateLimit(`page:all:${String(slug).slice(0, 60)}`, 300, 3600))) throw precondition("That's a lot of messages. Try again later, or call us.");
    const { site: _site, ...rest } = v;
    return { ok: true, at: Date.now(), data: await submitPage(String(slug), rest, await viaCode(), onPhone(await userAgent())) };
  });
}

/** A visitor began answering. It only adds one to a count, and says nothing back. */
export async function startedFormAction(slug: string, via: string): Promise<void> {
  try {
    const agent = await userAgent();
    const ip = (await clientIp()) ?? "none";
    if (ROBOT.test(agent ?? "bot") || !(await rateLimit(`start:${ip}`, 30, 3600)) || !(await rateLimit(`start:all:${String(slug).slice(0, 60)}`, 2000, 3600))) return;
    await formStarted(String(slug).slice(0, 80), { source: cleanSource(via), phone: onPhone(agent) });
  } catch (e) {
    console.error("form start", e);
  }
}

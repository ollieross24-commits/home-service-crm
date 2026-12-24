"use server";
import { submitPage } from "@/server/domain/outbound/pages";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { viaCode } from "@/server/security/affiliate-cookie";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

/** A visitor sends in a form. Anyone can call this, so it's limited per visitor and per page. */
export async function submitPageAction(slug: string, v: Parameters<typeof submitPage>[1] & { site?: string }): Promise<ActionState> {
  return safeAction(async () => {
    // Only a robot fills in the hidden box.
    if (v?.site) return { ok: true, at: Date.now(), data: { thanks: { title: "Thanks, we got it", body: "" } } };
    const ip = (await clientIp()) ?? "none";
    if (!(await rateLimit(`page:${ip}`, 10, 3600)) || !(await rateLimit(`page:all:${String(slug).slice(0, 60)}`, 300, 3600))) throw precondition("That's a lot of messages. Try again later, or call us.");
    const { site: _site, ...rest } = v;
    return { ok: true, at: Date.now(), data: await submitPage(String(slug), rest, await viaCode()) };
  });
}

"use server";
import { askToJoin } from "@/server/domain/affiliates";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

/** Anyone can call this, so it's limited per visitor and per page. */
export async function askToJoinAction(slug: string, v: Parameters<typeof askToJoin>[1] & { site?: string }): Promise<ActionState> {
  return safeAction(async () => {
    // Only a robot fills in the hidden box.
    if (v?.site) return { ok: true, at: Date.now() };
    const ip = (await clientIp()) ?? "none";
    if (!(await rateLimit(`affiliate-ask:${ip}`, 5, 3600)) || !(await rateLimit(`affiliate-ask:all:${String(slug).slice(0, 60)}`, 60, 3600))) throw precondition("That's a lot of requests. Try again in an hour.");
    const { site: _site, ...rest } = v;
    await askToJoin(String(slug), rest);
    return { ok: true, at: Date.now() };
  });
}

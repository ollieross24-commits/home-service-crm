"use server";
import { payRequest, payRequestOpened } from "@/server/domain/outbound/pay-requests";
import { getActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

// Anyone with the link can call these, so each one is limited per visitor.
async function limit(what: string, token: string, max: number) {
  const ip = (await clientIp()) ?? "none";
  return rateLimit(`pay-request-${what}:${ip}:${String(token).slice(0, 22)}`, max, 600);
}

export async function openedAction(token: string): Promise<void> {
  // Somebody signed in is almost always checking their own link.
  if (await getActor()) return;
  if (await limit("open", token, 6)) await payRequestOpened(String(token)).catch((e) => console.error(e));
}
export async function payAction(token: string, who: { name: string; email: string }): Promise<ActionState> {
  return safeAction(async () => {
    if (!(await limit("pay", token, 10))) throw precondition("Too many tries. Wait a few minutes, then try again.");
    const { url } = await payRequest(String(token), { name: String(who?.name ?? ""), email: String(who?.email ?? "") });
    return { ok: true, at: Date.now(), data: url };
  });
}

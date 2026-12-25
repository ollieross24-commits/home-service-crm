"use server";
import { declineProposal, payProposal, proposalOpened, signProposal } from "@/server/domain/outbound/proposals";
import { getActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { clientIp, rateLimit, userAgent } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

// Anyone with the link can call these, so each one is limited per visitor.
async function limit(what: string, token: string, max: number) {
  const ip = (await clientIp()) ?? "none";
  return rateLimit(`proposal-${what}:${ip}:${String(token).slice(0, 22)}`, max, 600);
}

export async function openedAction(token: string): Promise<void> {
  // Somebody signed in is almost always checking their own link.
  if (await getActor()) return;
  if (await limit("open", token, 6)) await proposalOpened(String(token)).catch((e) => console.error(e));
}
export async function signProposalAction(token: string, v: Parameters<typeof signProposal>[1]): Promise<ActionState> {
  return safeAction(async () => {
    if (!(await limit("sign", token, 10))) throw precondition("Too many tries. Wait a few minutes, then try again.");
    await signProposal(String(token), v, { ip: await clientIp(), userAgent: await userAgent() });
    return { ok: true, at: Date.now() };
  });
}
export async function payProposalAction(token: string): Promise<ActionState> {
  return safeAction(async () => {
    if (!(await limit("pay", token, 10))) throw precondition("Too many tries. Wait a few minutes, then try again.");
    return { ok: true, at: Date.now(), data: await payProposal(String(token)) };
  });
}
export async function declineProposalAction(token: string, reason: string): Promise<ActionState> {
  return safeAction(async () => {
    if (!(await limit("sign", token, 10))) throw precondition("Too many tries. Wait a few minutes, then try again.");
    await declineProposal(String(token), String(reason ?? ""));
    return { ok: true, at: Date.now() };
  });
}

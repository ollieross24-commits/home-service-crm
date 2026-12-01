"use server";
import { signPlan } from "@/server/domain/plans";
import { clientIp, rateLimit, userAgent } from "@/server/security/rate-limit";
import { toResult } from "@/server/domain/_core/command";

export async function signPlanAction(input: { token: string; signerName: string; signatureImage: string; agree: boolean }) {
  const ip = (await clientIp()) ?? "unknown";
  if (!(await rateLimit(`plan-sign:${ip}:${input.token.slice(0, 12)}`, 10, 60))) return { ok: false as const, message: "Too many attempts. Please wait a minute." };
  try {
    await signPlan({ ...input, agree: input.agree as true }, { ip: await clientIp(), userAgent: await userAgent() });
    return { ok: true as const };
  } catch (e) {
    const r = toResult(e);
    return { ok: false as const, message: r.ok ? "" : r.error.message };
  }
}

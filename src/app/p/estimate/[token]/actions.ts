"use server";
import { publicAcceptEstimate, publicAvailableSlots, publicDeclineEstimate } from "@/server/domain/estimates";
import { clientIp, rateLimit, userAgent } from "@/server/security/rate-limit";
import { toResult } from "@/server/domain/_core/command";

async function guard(token: string) {
  const ip = (await clientIp()) ?? "unknown";
  return rateLimit(`public-estimate:${ip}:${token.slice(0, 12)}`, 20, 60);
}

export async function slotsAction(token: string) {
  if (!(await guard(token))) return { windowMinutes: 0, days: [] };
  return publicAvailableSlots(token, 21);
}

export async function acceptAction(input: { token: string; signerName: string; signerEmail?: string; signatureImage?: string | null; agree: boolean; selectedOptionalIds: string[]; slot?: string | null }) {
  if (!(await guard(input.token))) return { ok: false as const, message: "Too many attempts. Please wait a minute and try again." };
  try {
    const res = await publicAcceptEstimate({ ...input, agree: input.agree as true }, { ip: await clientIp(), userAgent: await userAgent() });
    return { ok: true as const, data: res };
  } catch (e) {
    const r = toResult(e);
    return { ok: false as const, message: r.ok ? "" : r.error.message, fieldErrors: r.ok ? undefined : r.error.fieldErrors };
  }
}

export async function declineAction(token: string, reason: string) {
  if (!(await guard(token))) return { ok: false as const, message: "Too many attempts." };
  try {
    await publicDeclineEstimate(token, reason || null);
    return { ok: true as const };
  } catch (e) {
    const r = toResult(e);
    return { ok: false as const, message: r.ok ? "" : r.error.message };
  }
}

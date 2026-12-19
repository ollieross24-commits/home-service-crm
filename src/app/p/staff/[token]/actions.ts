"use server";
import { signStaffAgreement } from "@/server/domain/staff-agreements";
import { clientIp, rateLimit, userAgent } from "@/server/security/rate-limit";
import { toResult } from "@/server/domain/_core/command";

export async function signStaffAction(input: {
  token: string;
  signerName: string;
  signatureImage: string;
  guardianName?: string;
  guardianSignature?: string;
  ids?: string[];
  agree: boolean;
}) {
  const ip = (await clientIp()) ?? "unknown";
  if (!(await rateLimit(`staff-sign:${ip}:${input.token.slice(0, 12)}`, 10, 60)))
    return { ok: false as const, message: "Too many attempts. Please wait a minute." };
  try {
    await signStaffAgreement({ ...input, agree: input.agree as true }, { ip: await clientIp(), userAgent: await userAgent() });
    return { ok: true as const };
  } catch (e) {
    const r = toResult(e);
    return { ok: false as const, message: r.ok ? "" : r.error.message };
  }
}

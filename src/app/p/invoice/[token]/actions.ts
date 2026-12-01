"use server";
import { startCardCheckout } from "@/server/domain/payments";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import { toResult } from "@/server/domain/_core/command";

export async function payByCardAction(token: string, tipCents: number, saveCard: boolean) {
  const ip = (await clientIp()) ?? "unknown";
  if (!(await rateLimit(`pay:${ip}:${token.slice(0, 12)}`, 10, 60))) return { ok: false as const, message: "Too many attempts. Please wait a minute." };
  try {
    return { ok: true as const, url: await startCardCheckout(token, Math.max(0, Math.round(tipCents)), { saveCard }) };
  } catch (e) {
    const r = toResult(e);
    return { ok: false as const, message: r.ok ? "Something went wrong" : r.error.message };
  }
}

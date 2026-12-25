"use server";
import { getActor } from "@/server/auth/context";
import { reportOpened } from "@/server/domain/outbound/site-checks";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

/** Anyone with the link can call this, so it's limited per visitor. */
export async function reportOpenedAction(token: string): Promise<void> {
  // Somebody signed in is almost always checking their own link.
  if (await getActor()) return;
  const ip = (await clientIp()) ?? "none";
  if (await rateLimit(`report-open:${ip}:${String(token).slice(0, 22)}`, 6, 600)) await reportOpened(String(token)).catch((e) => console.error(e));
}

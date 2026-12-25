"use server";
import { after } from "next/server";
import { z } from "zod";
import { safeAction } from "@/server/actions/run";
import { getActor } from "@/server/auth/context";
import { invalid, precondition } from "@/server/domain/_core/errors";
import { clientPageOpened, sendPortalAgain } from "@/server/domain/outbound/portal";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

/** Runs once the page has been on screen for a moment, which a mail scanner or a link preview never does. */
export async function seenAction(token: string): Promise<void> {
  // Somebody signed in is almost always checking what their client sees.
  if (await getActor()) return;
  if (await rateLimit(`client-seen:${(await clientIp()) ?? "none"}:${String(token).slice(0, 22)}`, 6, 600)) await clientPageOpened(String(token)).catch((e) => console.error(e));
}

/** Says the same for every address, and just as fast: the looking up and sending happen after the answer. */
export async function askAgainAction(slug: string, raw: { email: string; site: string }): Promise<ActionState> {
  return safeAction(async () => {
    const done: ActionState = { ok: true, at: Date.now() };
    // Only a robot fills in the hidden box.
    if (raw?.site) return done;
    const email = z.email().max(200).safeParse(String(raw?.email ?? "").trim());
    if (!email.success) throw invalid("Enter a full email address, like name@business.com", { email: ["Enter a full email address, like name@business.com"] });
    if (!(await rateLimit(`client-again:${(await clientIp()) ?? "none"}`, 8, 3600))) throw precondition("That's a lot of tries. Wait an hour, or call us.");
    after(() => sendPortalAgain(String(slug), email.data).catch((e) => console.error(e)));
    return done;
  });
}

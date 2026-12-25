"use server";
import { revalidatePath } from "next/cache";
import { savePayTo } from "@/server/domain/affiliates";
import { safeAction } from "@/server/actions/run";
import { precondition } from "@/server/domain/_core/errors";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

/** Anyone with the link can call this, so it's limited per visitor and per page. */
export async function savePayToAction(token: string, payTo: string): Promise<ActionState> {
  return safeAction(async () => {
    const who = String(token).slice(0, 22);
    if (!(await rateLimit(`payto:${(await clientIp()) ?? "none"}`, 10, 3600)) || !(await rateLimit(`payto:${who}`, 5, 86400))) throw precondition("That's a lot of changes. Try again tomorrow, or write to us.");
    await savePayTo(String(token), String(payTo ?? ""));
    revalidatePath(`/p/affiliate/${token}`);
    return { ok: true, message: "Saved", at: Date.now() };
  });
}

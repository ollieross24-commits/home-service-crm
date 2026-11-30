import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import type { Result } from "@/server/domain/_core/errors";
import { toResult } from "@/server/domain/_core/command";

/** Convert a domain Result into the ActionState shape forms understand. */
export function fromResult(res: Result<unknown>, successMessage?: string, revalidate?: string | string[]): ActionState {
  if (res.ok) {
    for (const p of [revalidate ?? []].flat()) revalidatePath(p);
    return { ok: true, message: successMessage, at: Date.now(), data: res.data as unknown };
  }
  return { ok: false, message: res.error.message, fieldErrors: res.error.fieldErrors, at: Date.now() };
}

/** Wrap an action body; unexpected errors become a safe error state (redirects pass through). */
export async function safeAction(fn: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (e) {
    unstable_rethrow(e);
    const r = toResult(e);
    return r.ok ? { ok: true, at: Date.now() } : { ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors, at: Date.now() };
  }
}

/** FormData → plain object. Repeated keys become arrays; checkboxes "on" → true. */
export function formObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("$ACTION")) continue;
    const val = typeof v === "string" ? (v === "on" ? true : v) : v;
    if (k.endsWith("[]")) {
      const key = k.slice(0, -2);
      ((out[key] as unknown[]) ??= []).push(val);
    } else if (k in out) {
      out[k] = [out[k], val].flat();
    } else out[k] = val;
  }
  return out;
}

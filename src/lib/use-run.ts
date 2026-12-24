"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionState } from "@/lib/action-state";

/** Runs a server action, shows how it went, and refreshes the page behind it. */
export function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>, after?: (r: ActionState) => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        after?.(r);
        router.refresh();
      } else toast.error(Object.values(r.fieldErrors ?? {})[0]?.[0] ?? r.message ?? "That didn't work. Nothing was saved.");
    });
  return { pending, run };
}

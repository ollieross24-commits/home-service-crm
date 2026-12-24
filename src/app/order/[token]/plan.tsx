"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { goPay } from "@/lib/go-pay";
import type { ActionState } from "@/lib/action-state";
import { changeCardAction, stopPlanAction } from "./actions";

/** Change the card or stop, without signing in or writing to anybody. Stopping asks once more, on the page itself. */
export function PlanButtons({ token, canStop, stopping, late, until }: { token: string; canStop: boolean; stopping: boolean; late: boolean; /** The last day they've paid for. */ until: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = (f: () => Promise<ActionState>, then: (r: ActionState) => void) =>
    start(async () => {
      setMsg(null);
      const r = await f();
      if (r.ok) then(r);
      else setMsg(r.message ?? "That didn't go through. Try again.");
    });
  const big = "h-12 text-[16px]";
  return (
    <div className="mt-5">
      {asking ? (
        <div role="group" aria-label="Stop it" className="space-y-4">
          <p className="max-w-[48ch] text-[16.5px] leading-relaxed">{until && !late ? `You keep it until ${until}, and you won't be charged again.` : "It stops right away, and you won't be charged again."}</p>
          <div className="flex flex-wrap gap-2.5">
            <Button size="lg" className={big} loading={pending} onClick={() => run(() => stopPlanAction(token, true), () => (setAsking(false), router.refresh()))}>
              Stop it
            </Button>
            <Button size="lg" variant="secondary" className={big} disabled={pending} onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          {stopping ? (
            canStop && (
              <Button size="lg" variant="secondary" className={big} loading={pending} onClick={() => run(() => stopPlanAction(token, false), () => router.refresh())}>
                Keep it after all
              </Button>
            )
          ) : (
            <>
              <Button size="lg" variant={late ? "primary" : "secondary"} className={big} loading={pending} onClick={() => run(() => changeCardAction(token), (r) => goPay((r.data as { url: string }).url))}>
                Change your card
              </Button>
              {canStop && (
                <Button size="lg" variant="ghost" className={big} disabled={pending} onClick={() => setAsking(true)}>
                  Stop it
                </Button>
              )}
            </>
          )}
        </div>
      )}
      <p role="alert" className="mt-3 text-[15px] text-danger empty:hidden">{msg}</p>
    </div>
  );
}

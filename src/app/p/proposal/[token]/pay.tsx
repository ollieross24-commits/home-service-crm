"use client";
import { useState, useTransition } from "react";
import { CreditCard, Lock } from "lucide-react";
import { AutoRefresh } from "@/components/crm/auto-refresh";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { payProposalAction } from "./actions";

/** Amounts are already written out. `now` and `rest` are null when nothing is left there. */
export type ProposalBill = { now: string | null; rest: string | null; paid: string | null; restBy: string | null; url: string };

/** What's due right after signing, and where the rest is. */
export function ProposalPayment({ token, bill, canPay, back, us, call }: { token: string; bill: ProposalBill; canPay: boolean; back: "success" | "cancelled" | null; us: string; call: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, go] = useTransition();
  const rest = bill.rest && (
    <>
      The other {bill.rest} is on{" "}
      <a href={bill.url} className="text-foreground underline underline-offset-4">
        your invoice
      </a>
      {bill.restBy ? `, due ${bill.restBy}` : ""}.
    </>
  );

  if (!bill.now)
    return (
      <Alert tone="success" title={bill.paid ? `Signed, and ${bill.paid} is paid. Thank you` : "Signed. Thank you"}>
        {rest || (
          <>
            {us} will be in touch about what happens next.{" "}
            <a href={bill.url} className="text-foreground underline underline-offset-4">
              See your invoice
            </a>
          </>
        )}
      </Alert>
    );
  if (back === "success")
    return (
      <Alert title="Signed. We're waiting for your payment to be confirmed">
        <AutoRefresh seconds={4} />
        This usually takes a few seconds, and this page changes by itself. You don&apos;t have to pay again. {call} if it still says this in ten minutes.
      </Alert>
    );
  return (
    <section aria-labelledby="pp-due" className="rounded-lg border border-border bg-surface p-5 sm:p-6">
      <p className="text-[14px] text-muted-foreground">Signed. Thank you</p>
      <h2 id="pp-due" className="mt-1 text-[26px] font-semibold leading-tight tabular-nums tracking-[-0.01em]">
        {bill.now} is due now
      </h2>
      {rest && <p className="mt-1.5 text-[14px] text-muted-foreground">{rest}</p>}
      {back === "cancelled" && !error && <Alert tone="warning" className="mt-4">You left before paying, so nothing was charged.</Alert>}
      {error && <Alert tone="danger" className="mt-4">{error}</Alert>}
      {canPay ? (
        <>
          <Button
            size="lg"
            className="mt-5 h-12 w-full text-[16px]"
            loading={pending}
            onClick={() =>
              go(async () => {
                setError(null);
                const r = await payProposalAction(token);
                if (r.ok) window.location.href = String(r.data);
                else setError(r.message ?? "That didn't work. Try again.");
              })
            }
          >
            <CreditCard /> Pay {bill.now} by card
          </Button>
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[12.5px] text-muted-foreground">
            <Lock className="size-3" /> You pay on Stripe&apos;s page. {us} never sees your card number.
          </p>
        </>
      ) : (
        <a href={bill.url} className={buttonVariants({ size: "lg", className: "mt-5 h-12 w-full text-[16px]" })}>
          See your invoice and how to pay
        </a>
      )}
    </section>
  );
}

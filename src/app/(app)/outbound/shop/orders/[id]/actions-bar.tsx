"use client";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { useRun } from "@/lib/use-run";
import { clearOrderProblemAction, resendOrderAction, setOrderSentAction } from "../../actions";

export function OrderActions({ id, url, ships, sent }: { id: string; url: string; ships: boolean; sent: boolean }) {
  const { pending, run } = useRun();
  return (
    <>
      <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "ghost" })}>
        See their page
      </a>
      <Button variant="secondary" disabled={pending} onClick={() => run(() => resendOrderAction(id))}>
        Send the receipt again
      </Button>
      {ships && (
        <Button variant={sent ? "secondary" : "primary"} disabled={pending} onClick={() => run(() => setOrderSentAction(id, !sent))}>
          {sent ? "Not sent after all" : "Mark as sent"}
        </Button>
      )}
    </>
  );
}

export function OrderProblem({ id, problem, canEdit }: { id: string; problem: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  return (
    <Alert tone="danger" title="Look at this one" className="mb-4">
      <p>{problem}</p>
      {canEdit && (
        <Button size="sm" variant="secondary" className="mt-2" disabled={pending} onClick={() => run(() => clearOrderProblemAction(id))}>
          It&apos;s sorted
        </Button>
      )}
    </Alert>
  );
}

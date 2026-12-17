"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, FileText, Lock, Ticket } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import type { ActionState } from "@/lib/action-state";
import { givenToAction, issueCardsAction, markPrintedAction, undoCardAction, voidCardAction } from "@/app/(app)/customers/referral-cards/actions";

export type PanelCard = {
  id: string;
  slot: number;
  code: string;
  status: string;
  usedAs: string | null;
  usedAt: string | null;
  usedByName: string | null;
  invoiceId: string | null;
  invoiceNumber: number | null;
  givenTo: string;
  amountCents: number;
  currency: string;
  /** Used by a new customer whose bill is paid in full, so it counts toward the house's own card. */
  counted: boolean;
};
export type PanelProgress = { used: number; needed: number; left: number; unlocked: boolean; ownUsed: boolean; pending: number };

const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(iso)) : "");

/** A house's referral cards on the customer page: each card's ID and status, who used it, and how close the house's own is to unlocking. */
export function ReferralCardsPanel({ customerId, cards, progress, canEdit, canUndo }: { customerId: string; cards: PanelCard[]; progress: PanelProgress; canEdit: boolean; canUndo: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const run = (fn: () => Promise<ActionState>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "Couldn't do that");
      router.refresh();
    });

  if (!cards.length) {
    return (
      <Card>
        <CardHeader title="Referral cards" description="Small cards this customer can give to friends. Each is worth the same amount off a new customer's first visit." actions={<Ticket className="size-5 text-muted-foreground" aria-hidden />} />
        {canEdit && (
          <CardBody>
            <Button variant="secondary" loading={pending} onClick={() => run(() => issueCardsAction(customerId))}>
              Give them their cards
            </Button>
          </CardBody>
        )}
      </Card>
    );
  }
  const status = progress.ownUsed ? "Their own card is used" : progress.unlocked ? "Their own card is unlocked" : `${progress.used} of ${progress.needed} counted (used by new customers, bill paid)`;
  return (
    <Card>
      <CardHeader
        title="Referral cards"
        description={status}
        actions={
          <Link href={`/api/referral-cards/${customerId}/pdf`} target="_blank" onClick={() => run(() => markPrintedAction(customerId))} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <FileText /> Print
          </Link>
        }
      />
      <CardBody className="space-y-2">
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={progress.needed} aria-valuenow={Math.min(progress.used, progress.needed)} aria-label="Cards used by new customers with a paid bill">
          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (progress.used / Math.max(1, progress.needed)) * 100)}%` }} />
        </div>
        <ul className="divide-y divide-border">
          {cards.map((c) => (
            <li key={c.id} className="space-y-1 py-2.5 text-[13.5px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[13px] font-medium">{c.code}</span>
                <Badge tone={c.status === "used" ? (c.usedAs === "new" && !c.counted ? "warning" : "success") : c.status === "void" ? "neutral" : "info"}>{c.status === "used" ? (c.usedAs === "new" && !c.counted ? "Used, bill not paid" : "Used") : c.status === "void" ? "Cancelled" : "Available"}</Badge>
                <span className="ml-auto tabular text-muted-foreground">{formatMoney(c.amountCents, c.currency)}</span>
              </div>
              {c.status === "used" && (
                <p className="flex items-center gap-1.5 text-muted-foreground">
                  <Check className="size-3.5 text-success" aria-hidden />
                  {c.usedAs === "owner" ? "Used by this house" : `Used by ${c.usedByName ?? "a new customer"}`} on{" "}
                  {c.invoiceId ? (
                    <Link href={`/invoices/${c.invoiceId}`} className="text-primary hover:underline">
                      invoice #{c.invoiceNumber}
                    </Link>
                  ) : (
                    "an invoice"
                  )}{" "}
                  · {when(c.usedAt)}
                </p>
              )}
              {c.status === "active" && (
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  {noteFor === c.id ? (
                    <form
                      className="flex w-full gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(() => givenToAction(c.id, note));
                        setNoteFor(null);
                      }}
                    >
                      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Who did they give it to?" className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-[13px]" aria-label="Who the card was given to" />
                      <Button size="sm" type="submit">
                        Save
                      </Button>
                    </form>
                  ) : (
                    <>
                      <span>{c.givenTo ? `Given to ${c.givenTo}` : "Not handed out yet"}</span>
                      {canEdit && (
                        <>
                          <button type="button" className="text-primary hover:underline" onClick={() => (setNoteFor(c.id), setNote(c.givenTo))}>
                            {c.givenTo ? "Change" : "Write down who"}
                          </button>
                          <button type="button" className="text-danger hover:underline" onClick={() => confirm(`Cancel card ${c.code}? It can no longer be used.`) && run(() => voidCardAction(c.id, customerId))}>
                            Cancel card
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
              {c.status === "used" && canUndo && (
                <button type="button" className="text-[13px] text-danger hover:underline" onClick={() => confirm(`Take ${c.code} back off invoice #${c.invoiceNumber}? The card becomes available again.`) && run(() => undoCardAction(c.id, customerId))}>
                  Undo referral card
                </button>
              )}
            </li>
          ))}
        </ul>
        {!progress.ownUsed && !progress.unlocked && (
          <p className="flex items-start gap-1.5 text-[13px] text-muted-foreground">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Their own card unlocks once {progress.left === 1 ? "one more" : `${progress.left} more`} of these is used by a new customer and that bill is paid in full.{progress.pending > 0 && ` ${progress.pending} used, waiting for the bill to be paid.`}
          </p>
        )}
      </CardBody>
    </Card>
  );
}

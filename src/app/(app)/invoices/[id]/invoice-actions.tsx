"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, BellRing, Copy, DollarSign, ExternalLink, FileCheck2, Gift, MoreHorizontal, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Alert } from "@/components/ui/misc";
import { TextDocButton } from "@/components/crm/text-doc-button";
import { EmailDocButton } from "@/components/crm/email-doc-button";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { centsToInput } from "@/lib/money";
import type { ActionState } from "@/lib/action-state";
import { redeemGiftAction } from "../../gift-certificates/actions";
import { issueAction, markSentAction, recordPaymentAction, refundAction, sendAction, voidAction } from "../actions";

export function InvoiceActions({
  invoice,
  perms,
  emailConnected = false,
}: {
  invoice: { id: string; status: string; balanceCents: number; publicUrl: string; email: string | null };
  perms: { send: boolean; collect: boolean; void: boolean };
  /** The business's own email domain is verified, so Squall can send it for them. */
  emailConnected?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [payOpen, setPayOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [sendMsg, setSendMsg] = useState<string | null>(null);
  const open = ["open", "partially_paid"].includes(invoice.status);
  const run = (fn: () => Promise<ActionState>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        after?.();
      } else toast.error(r.message ?? "Failed");
      router.refresh();
    });
  return (
    <div className="flex flex-wrap gap-2">
      {perms.collect && (open || invoice.status === "draft") && invoice.balanceCents > 0 && (
        <Button onClick={() => setPayOpen(true)}>
          <DollarSign /> Record payment
        </Button>
      )}
      {perms.collect && open && invoice.balanceCents > 0 && (
        <Button variant="secondary" onClick={() => setGiftOpen(true)}>
          <Gift /> Use gift certificate
        </Button>
      )}
      {perms.send && invoice.status !== "void" && invoice.status !== "paid" && emailConnected && (
        <Button
          variant="secondary"
          loading={pending}
          onClick={() =>
            start(async () => {
              const r = await sendAction(invoice.id, false);
              if (r.ok) {
                toast.success(r.message);
                setSendMsg(null);
              } else setSendMsg(r.message ?? "Failed");
              router.refresh();
            })
          }
        >
          <Send /> {invoice.status === "draft" ? "Issue & email" : "Email invoice"}
        </Button>
      )}
      <Button
        variant="secondary"
        onClick={() => {
          navigator.clipboard.writeText(invoice.publicUrl);
          toast.success(invoice.status === "draft" ? "Link copied — issue the invoice so the customer can open it" : "Payment link copied");
        }}
      >
        <Copy /> Copy link
      </Button>
      {perms.send && invoice.status !== "void" && invoice.status !== "paid" && <TextDocButton kind={open && invoice.status !== "draft" && invoice.balanceCents > 0 ? "invoice_reminder" : "invoice"} id={invoice.id} label={invoice.status === "draft" ? "Issue & text" : "Text"} />}
      {perms.send && invoice.status !== "void" && invoice.status !== "paid" && (
        <EmailDocButton kind={open && invoice.status !== "draft" && invoice.balanceCents > 0 ? "invoice_reminder" : "invoice"} id={invoice.id} label={invoice.status === "draft" ? "Issue & email" : open && invoice.balanceCents > 0 ? "Email reminder" : "Email"} />
      )}
      <Dropdown>
        <DropdownTrigger asChild>
          <Button variant="secondary" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownTrigger>
        <DropdownContent>
          {invoice.status !== "draft" && (
            <DropdownItem asChild>
              <a href={invoice.publicUrl} target="_blank" rel="noreferrer">
                <ExternalLink /> View as customer
              </a>
            </DropdownItem>
          )}
          {perms.send && invoice.status === "draft" && (
            <DropdownItem onSelect={() => run(() => issueAction(invoice.id))}>
              <FileCheck2 /> Issue without sending
            </DropdownItem>
          )}
          {perms.send && open && (
            <>
              <DropdownItem onSelect={() => run(() => sendAction(invoice.id, true))}>
                <BellRing /> Send payment reminder
              </DropdownItem>
              <DropdownItem onSelect={() => run(() => markSentAction(invoice.id))}>
                <Send /> Mark as sent (shared another way)
              </DropdownItem>
            </>
          )}
          {perms.void && invoice.status !== "void" && (
            <>
              <DropdownSeparator />
              <DropdownItem className="text-danger" onSelect={() => setVoidOpen(true)}>
                <Ban /> Void invoice
              </DropdownItem>
            </>
          )}
        </DropdownContent>
      </Dropdown>
      {sendMsg && (
        <Alert tone="warning" className="w-full">
          {sendMsg}
        </Alert>
      )}

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent title="Record a payment" description="For cash, e-Transfer, cheque or a card taken outside the app.">
          <ActionForm action={recordPaymentAction} onSuccess={() => setPayOpen(false)}>
            <DialogBody>
              <FormError />
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField name="amount" label="Amount ($)" inputMode="decimal" defaultValue={centsToInput(invoice.balanceCents)} required />
                <TextField name="tip" label="Tip ($)" inputMode="decimal" placeholder="0.00" />
                <SelectField name="method" label="Method" defaultValue="etransfer">
                  <option value="etransfer">Interac e-Transfer</option>
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="card">Card (other terminal)</option>
                  <option value="other">Other</option>
                </SelectField>
                <TextField name="receivedOn" label="Received on" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
                <TextField name="reference" label="Reference" placeholder="e-Transfer ref, cheque #…" className="sm:col-span-2" />
              </div>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setPayOpen(false)}>
                Cancel
              </Button>
              <SubmitButton>Record payment</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>

      <Dialog open={giftOpen} onOpenChange={setGiftOpen}>
        <DialogContent title="Use a gift certificate" description="Type the number printed on the certificate. Its value comes off this bill, up to the balance.">
          <ActionForm action={redeemGiftAction} onSuccess={() => setGiftOpen(false)}>
            <DialogBody>
              <FormError />
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField name="code" label="Certificate number" placeholder="RW-AB12-CD34" required autoCapitalize="characters" autoComplete="off" className="sm:col-span-2" />
                <TextField name="amount" label="Amount to use (optional)" inputMode="decimal" placeholder="All it can cover" hint="Leave blank to use as much as the bill needs." className="sm:col-span-2" />
              </div>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setGiftOpen(false)}>
                Cancel
              </Button>
              <SubmitButton>Take it off the bill</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>

      <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
        <DialogContent title="Void invoice" description="The invoice stays on record marked void, and its amounts are reversed in your books.">
          <DialogBody>
            <Field label="Reason" required>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setVoidOpen(false)}>
              Keep invoice
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => voidAction(invoice.id, reason), () => setVoidOpen(false))}>
              Void invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function PaymentRow({ invoiceId, paymentId, maxCents }: { invoiceId: string; paymentId: string; maxCents: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 mt-1" onClick={() => setOpen(true)}>
        <RotateCcw /> Refund
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Refund payment" description="Card payments are refunded through Stripe; cash and e-Transfer refunds are recorded here after you pay them back.">
          <ActionForm action={refundAction} onSuccess={() => setOpen(false)}>
            <DialogBody>
              <FormError />
              <input type="hidden" name="paymentId" value={paymentId} />
              <input type="hidden" name="invoiceId" value={invoiceId} />
              <Field label="Amount ($)">
                <Input name="amount" inputMode="decimal" defaultValue={centsToInput(maxCents)} />
              </Field>
              <TextField name="reason" label="Reason" required />
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <SubmitButton variant="danger">Refund</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </>
  );
}

"use client";
import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { centsToInput, formatMoney, parseMoneyToCents } from "@/lib/money";
import { previewGiftCodeAction, redeemGiftAction } from "../../gift-certificates/actions";

type Preview = Awaited<ReturnType<typeof previewGiftCodeAction>>;

/**
 * Use a gift certificate like a discount code: type its number, see what's left on it, choose how much goes on this bill,
 * and optionally tell the customer their new balances by email and/or text.
 */
export function ApplyGiftButton({ invoiceId, currency, customer, canEmail, canText }: { invoiceId: string; currency: string; customer: { name: string; email: string | null; phone: string | null }; canEmail: boolean; canText: boolean }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [preview, setPreview] = useState<Preview>(null);
  const [looking, setLooking] = useState(false);
  const emailOk = canEmail && !!customer.email;
  const textOk = canText && !!customer.phone;
  const [email, setEmail] = useState(emailOk);
  const [text, setText] = useState(textOk);
  const money = (c: number) => formatMoney(c, currency);

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    if (code.trim().length < 6) return;
    setLooking(true);
    const t = setTimeout(async () => {
      const p = await previewGiftCodeAction(code, invoiceId);
      setPreview(p);
      if (p?.found && p.maxCents > 0) setAmount(centsToInput(p.maxCents));
      setLooking(false);
    }, 350);
    return () => clearTimeout(t);
  }, [code, invoiceId, open]);

  const found = preview?.found ? preview : null;
  const cents = parseMoneyToCents(amount) ?? 0;
  const tooMuch = found ? cents > found.maxCents : false;
  const usable = !!found && found.maxCents > 0 && cents > 0 && !tooMuch;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Gift /> Use gift certificate
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Apply a gift certificate" description="Type the number on the certificate. You choose how much of it goes on this bill; the rest stays on the certificate.">
          <ActionForm action={redeemGiftAction} onSuccess={() => { setOpen(false); setCode(""); setAmount(""); }}>
            <DialogBody>
              <FormError />
              <input type="hidden" name="invoiceId" value={invoiceId} />
              <div className="space-y-3">
                <Field label="Certificate number" htmlFor="gcode">
                  <Input id="gcode" name="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="RW-AB12-CD34" autoCapitalize="characters" autoComplete="off" spellCheck={false} className="font-mono" required />
                </Field>
                {looking && <p className="text-[13px] text-muted-foreground">Checking…</p>}
                {preview && !preview.found && <p className="text-[13px] text-danger">That number isn&apos;t one of yours. Check it and try again.</p>}
                {found && (
                  <div className="rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-[13.5px]">
                    <p className="font-medium">
                      {found.code}
                      {found.toName ? ` · for ${found.toName}` : ""}
                    </p>
                    <p className="text-muted-foreground">
                      {money(found.remainingCents)} left of {money(found.valueCents)} · bill balance {money(found.invoiceBalanceCents)}
                    </p>
                    {found.reason && <p className="mt-1 text-danger">{found.reason}</p>}
                  </div>
                )}
                {found && found.maxCents > 0 && (
                  <>
                    <Field label={`How much to use (${currency})`} htmlFor="gamt" error={tooMuch ? `The most you can use is ${money(found.maxCents)}.` : undefined}>
                      <div className="flex gap-2">
                        <Input id="gamt" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                        <Button type="button" variant="secondary" onClick={() => setAmount(centsToInput(found.maxCents))}>
                          Use {money(found.maxCents)}
                        </Button>
                      </div>
                    </Field>
                    {usable && (
                      <dl className="space-y-1 rounded-lg border border-border px-3 py-2.5 text-[13.5px]">
                        <div className="flex justify-between">
                          <dt>Bill balance after</dt>
                          <dd className="tabular font-medium">{money(found.invoiceBalanceCents - cents)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt>Left on the certificate after</dt>
                          <dd className="tabular font-medium">{money(found.remainingCents - cents)}</dd>
                        </div>
                      </dl>
                    )}
                    <div className="space-y-2 border-t border-border pt-3">
                      <p className="text-[13px] font-medium">Tell {customer.name.split(" ")[0] || "the customer"} the new balances</p>
                      <label className={`flex items-start gap-2 text-[13.5px] ${emailOk ? "" : "opacity-60"}`}>
                        <Checkbox name="notifyEmail" checked={email && emailOk} onCheckedChange={(v) => setEmail(v === true)} disabled={!emailOk} className="mt-0.5" />
                        <span>
                          Email them{emailOk ? ` at ${customer.email}` : ""}, with the updated certificate attached
                          {!customer.email && <span className="block text-muted-foreground">No email on file for this customer.</span>}
                          {customer.email && !canEmail && <span className="block text-muted-foreground">Email isn&apos;t set up for your business yet.</span>}
                        </span>
                      </label>
                      <label className={`flex items-start gap-2 text-[13.5px] ${textOk ? "" : "opacity-60"}`}>
                        <Checkbox name="notifySms" checked={text && textOk} onCheckedChange={(v) => setText(v === true)} disabled={!textOk} className="mt-0.5" />
                        <span>
                          Text them
                          {!customer.phone && <span className="block text-muted-foreground">No phone number on file for this customer.</span>}
                          {customer.phone && !canText && <span className="block text-muted-foreground">Connect Quo to send texts.</span>}
                        </span>
                      </label>
                    </div>
                  </>
                )}
              </div>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <SubmitButton disabled={!usable}>Apply to bill</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </>
  );
}

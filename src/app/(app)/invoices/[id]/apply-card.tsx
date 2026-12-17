"use client";
import { useEffect, useState } from "react";
import { Ticket } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/money";
import { previewCardAction, redeemCardAction } from "../../customers/referral-cards/actions";

type Preview = Awaited<ReturnType<typeof previewCardAction>>;

/** Take a referral card off this bill: type the ID on the card and see right away whether it can be used here. */
export function ApplyCardButton({ invoiceId, currency }: { invoiceId: string; currency: string }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<Preview>(null);
  const [looking, setLooking] = useState(false);
  const money = (c: number) => formatMoney(c, currency);

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    if (code.trim().length < 6) return;
    setLooking(true);
    const t = setTimeout(async () => {
      setPreview(await previewCardAction(code, invoiceId));
      setLooking(false);
    }, 350);
    return () => clearTimeout(t);
  }, [code, invoiceId, open]);

  const found = preview?.found ? preview : null;
  const usable = !!found && !!found.as;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Ticket /> Use referral card
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Use a referral card" description="Type the ID printed on the card. It can be used once, on a new customer's first bill, or by the house it was given to after enough of their other cards were used.">
          <ActionForm action={redeemCardAction} onSuccess={() => { setOpen(false); setCode(""); }}>
            <DialogBody>
              <FormError />
              <input type="hidden" name="invoiceId" value={invoiceId} />
              <div className="space-y-3">
                <Field label="Card ID" htmlFor="rcode">
                  <Input id="rcode" name="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="RC-AB12-CD34" autoCapitalize="characters" autoComplete="off" spellCheck={false} className="font-mono" required />
                </Field>
                {looking && <p className="text-[13px] text-muted-foreground">Checking…</p>}
                {preview && !preview.found && <p className="text-[13px] text-danger">That ID isn&apos;t one of yours. Check it and try again.</p>}
                {found && (
                  <div className="rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-[13.5px]">
                    <p className="font-medium">
                      {found.code} · {money(found.amountCents)} off
                    </p>
                    <p className="text-muted-foreground">Given to {found.ownerName}</p>
                    {found.reason ? <p className="mt-1 text-danger">{found.reason}</p> : <p className="mt-1">{found.as === "owner" ? "This house is using its own card." : "A new customer's first bill."} Takes {money(found.applyCents)} off this bill.</p>}
                  </div>
                )}
              </div>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <SubmitButton disabled={!usable}>Take off the bill</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </>
  );
}

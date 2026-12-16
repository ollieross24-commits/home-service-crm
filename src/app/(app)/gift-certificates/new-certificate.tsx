"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextAreaField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { Field } from "@/components/ui/field";
import { createGiftAction } from "./actions";

/** Makes a numbered certificate. Leave the value blank to reserve a number now and add the value when it's sold. */
export function NewCertificateButton() {
  const [open, setOpen] = useState(false);
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> New certificate
        </Button>
      </DialogTrigger>
      <DialogContent title="New gift certificate" description="It gets its own number, saved here, that you can print on the card.">
        <ActionForm
          action={createGiftAction}
          onSuccess={(s) => {
            setOpen(false);
            setCustomer(null);
            const code = (s.data as { id?: string } | undefined)?.id;
            if (code) router.push(`/gift-certificates/${code}`);
          }}
        >
          <DialogBody>
            <FormError />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="value" label="Value ($)" inputMode="decimal" placeholder="Add later" hint="Leave blank to just reserve a number." />
              <div />
              <Field label="Customer" hint="Optional. They'll see it, and what's left on it, in their client portal." className="sm:col-span-2">
                <CustomerPicker value={customer} onChange={setCustomer} />
                <input type="hidden" name="customerId" value={customer?.id ?? ""} />
              </Field>
              <TextField name="toName" label="For" placeholder="Who it's for (optional)" />
              <TextField name="fromName" label="From" placeholder="Who it's from (optional)" />
              <TextAreaField name="message" label="Message" rows={2} className="sm:col-span-2" placeholder="Happy birthday!" />
              <label className="flex items-center gap-2 text-[13.5px] sm:col-span-2">
                <Checkbox name="showNames" /> Print the names and message on the certificate
              </label>
              <TextAreaField name="notes" label="Private note" rows={2} className="sm:col-span-2" placeholder="Only you see this" />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton>Make certificate</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

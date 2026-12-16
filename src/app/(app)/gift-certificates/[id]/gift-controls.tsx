"use client";
import { useState, useTransition } from "react";
import { Ban, Copy, RotateCcw, Truck } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextAreaField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/switch";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { Field } from "@/components/ui/field";
import { markShippedAction, updateGiftAction, voidGiftAction } from "../actions";

type Cert = {
  id: string;
  status: string;
  valueCents: number | null;
  toName: string;
  fromName: string;
  showNames: boolean;
  message: string;
  notes: string;
  delivery: string;
  shippedAt: string | null;
  link: string;
  canLink: boolean;
  customer: CustomerOption | null;
};

/** Edit the details, add the value to a reserved number, mark it shipped, or void it. */
export function GiftControls({ cert }: { cert: Cert }) {
  const [pending, start] = useTransition();
  const [customer, setCustomer] = useState<CustomerOption | null>(cert.customer);
  const isVoid = cert.status === "void";
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string | null }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "That didn't work");
    });
  const used = cert.status === "used";
  return (
    <Card className="p-4">
      <ActionForm action={updateGiftAction} className="space-y-3">
        <input type="hidden" name="id" value={cert.id} />
        <FormError />
        {cert.status === "draft" || cert.valueCents == null ? (
          <TextField name="value" label="Value ($)" inputMode="decimal" placeholder="e.g. 100" hint="Add the value once it's sold. It becomes active when you save." />
        ) : (
          <input type="hidden" name="value" value="" />
        )}
        <Field label="Customer" hint="They see this certificate, and what's left on it, in their client portal.">
          <CustomerPicker value={customer} onChange={setCustomer} />
          <input type="hidden" name="customerId" value={customer?.id ?? ""} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="toName" label="For" defaultValue={cert.toName} />
          <TextField name="fromName" label="From" defaultValue={cert.fromName} />
        </div>
        <TextAreaField name="message" label="Message" rows={2} defaultValue={cert.message} />
        <label className="flex items-center gap-2 text-[13.5px]">
          <Checkbox name="showNames" defaultChecked={cert.showNames} /> Print the names and message
        </label>
        <TextAreaField name="notes" label="Private note" rows={2} defaultValue={cert.notes} />
        <div className="flex justify-end">
          <SubmitButton>Save</SubmitButton>
        </div>
      </ActionForm>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
        {cert.canLink && (
          <Button
            variant="secondary"
            onClick={() => {
              navigator.clipboard?.writeText(cert.link).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy"));
            }}
          >
            <Copy /> Copy buyer link
          </Button>
        )}
        {cert.delivery === "shipped" && !isVoid && (
          <Button variant="secondary" disabled={pending} onClick={() => run(() => markShippedAction(cert.id, !cert.shippedAt))}>
            <Truck /> {cert.shippedAt ? "Mark not shipped" : "Mark shipped"}
          </Button>
        )}
        {isVoid ? (
          <Button variant="secondary" disabled={pending} onClick={() => run(() => voidGiftAction(cert.id, true))}>
            <RotateCcw /> Restore
          </Button>
        ) : (
          !used && (
            <Button variant="danger-ghost" disabled={pending} onClick={() => confirm("Void this certificate? Its number stops working until you restore it.") && run(() => voidGiftAction(cert.id, false))}>
              <Ban /> Void
            </Button>
          )
        )}
      </div>
    </Card>
  );
}

"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { RunButton } from "@/components/run-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { useState } from "react";
import type { ActionState } from "@/lib/action-state";

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>;
type Run = () => Promise<ActionState>;

export function EditBusiness({ action, values, canEdit }: { action: Act; values: { name: string; email: string; phone: string; adminNote: string }; canEdit: boolean }) {
  return (
    <ActionForm action={action} className="space-y-3">
      <FormError />
      <fieldset disabled={!canEdit} className="space-y-3">
        <TextField name="name" label="Business name" defaultValue={values.name} required />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="email" label="Business email" type="email" defaultValue={values.email} />
          <TextField name="phone" label="Business phone" defaultValue={values.phone} />
        </div>
        <TextAreaField name="adminNote" label="Private note" hint="Only Squall staff see this." defaultValue={values.adminNote} rows={3} />
      </fieldset>
      {canEdit && (
        <div className="flex justify-end">
          <SubmitButton>Save</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ExtendTrial({ action }: { action: Act }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-2">
      <FormError />
      <SelectField name="days" label="Add trial days" defaultValue="14" className="min-w-0 flex-1">
        {[7, 14, 30, 60, 90].map((d) => (
          <option key={d} value={d}>
            {d} days
          </option>
        ))}
      </SelectField>
      <SubmitButton variant="secondary">Extend trial</SubmitButton>
    </ActionForm>
  );
}

export function DiscountForm({ action, remove, current }: { action: Act; remove: Run; current: { percent: number; until: string | null; note: string | null } | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="secondary">{current ? "Change discount" : "Give a discount"}</Button>
        </DialogTrigger>
        <DialogContent title="Discount" description="Percent off their Squall subscription. If they already pay, it goes on their next bill; otherwise it's on their checkout.">
          <ActionForm action={action} onSuccess={() => setOpen(false)}>
            <DialogBody className="space-y-3">
              <FormError />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField name="percent" label="Percent off" inputMode="numeric" defaultValue={current?.percent ? String(current.percent) : "20"} required />
                <SelectField name="months" label="For" defaultValue="">
                  <option value="">Good (no end)</option>
                  {[1, 2, 3, 6, 12, 24].map((m) => (
                    <option key={m} value={m}>
                      {m} month{m === 1 ? "" : "s"}
                    </option>
                  ))}
                </SelectField>
              </div>
              <TextField name="note" label="Why (optional)" placeholder="Early customer, referral, nonprofit…" defaultValue={current?.note ?? ""} />
              <div className="flex justify-end">
                <SubmitButton>Save discount</SubmitButton>
              </div>
            </DialogBody>
          </ActionForm>
        </DialogContent>
      </Dialog>
      {current && (
        <RunButton run={remove} variant="danger-ghost" confirm="Remove the discount? Their next bill is full price.">
          Remove discount
        </RunButton>
      )}
    </div>
  );
}

/** Asks for a reason, then runs a serious action (suspend, ban). */
export function ReasonButton({ action, label, title, description, confirmLabel }: { action: Act; label: string; title: string; description: string; confirmLabel: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="danger-ghost">{label}</Button>
      </DialogTrigger>
      <DialogContent title={title} description={description}>
        <ActionForm action={action} onSuccess={() => setOpen(false)}>
          <DialogBody className="space-y-3">
            <FormError />
            <TextAreaField name="reason" label="Reason" hint="They see this." rows={3} required />
            <div className="flex justify-end">
              <SubmitButton variant="danger">{confirmLabel}</SubmitButton>
            </div>
          </DialogBody>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export { RunButton };

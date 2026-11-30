"use client";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton, useFormState } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { PROVINCES } from "@/lib/holidays";
import { createCustomerAction, updateCustomerAction } from "./actions";

export type CustomFieldDef = { key: string; label: string; type: string; options: string[]; required: boolean };
export type CustomerFormValues = {
  id?: string;
  type: "residential" | "commercial";
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  altPhone: string | null;
  tags: string[];
  leadSourceId: string | null;
  smsOptIn: boolean;
  emailOptIn: boolean;
  marketingConsentAt: string | null;
  customFields: Record<string, unknown>;
};

function DuplicateRetry() {
  const { state, pending } = useFormState();
  const dup = (state.data as { duplicate?: boolean } | undefined)?.duplicate;
  if (!dup || state.ok !== false) return null;
  return (
    <Alert tone="warning" title="This might be someone you already have">
      {state.message}
      <div className="mt-2">
        <button type="submit" name="allowDuplicate" value="true" disabled={pending} className="text-[13px] font-medium text-primary hover:underline">
          Create a new customer anyway
        </button>
      </div>
    </Alert>
  );
}

export function CustomerForm({
  initial,
  sources,
  customFields,
  onDone,
  footer,
}: {
  initial?: CustomerFormValues;
  sources: { id: string; name: string }[];
  customFields: CustomFieldDef[];
  onDone?: () => void;
  footer?: (submit: React.ReactNode) => React.ReactNode;
}) {
  const [type, setType] = useState(initial?.type ?? "residential");
  const editing = !!initial?.id;
  const submit = <SubmitButton>{editing ? "Save customer" : "Create customer"}</SubmitButton>;
  return (
    <ActionForm action={editing ? updateCustomerAction : createCustomerAction} onSuccess={onDone} successToast={editing}>
      <div className="space-y-4 px-5 py-4">
        <FormError />
        <DuplicateRetry />
        {editing && <input type="hidden" name="id" value={initial!.id} />}
        <div className="flex gap-1 rounded-md bg-surface-2 p-1" role="radiogroup" aria-label="Customer type">
          {(["residential", "commercial"] as const).map((t) => (
            <label key={t} className={`flex-1 cursor-pointer rounded px-3 py-1.5 text-center text-[13px] font-medium capitalize ${type === t ? "bg-surface shadow-sm" : "text-muted-foreground"}`}>
              <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
              {t}
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {type === "commercial" && <TextField name="companyName" label="Company" defaultValue={initial?.companyName ?? ""} className="sm:col-span-2" autoFocus />}
          <TextField name="firstName" label={type === "commercial" ? "Contact first name" : "First name"} defaultValue={initial?.firstName ?? ""} autoFocus={type === "residential"} />
          <TextField name="lastName" label="Last name" defaultValue={initial?.lastName ?? ""} />
          <TextField name="phone" label="Mobile phone" type="tel" defaultValue={initial?.phone ?? ""} />
          <TextField name="email" label="Email" type="email" defaultValue={initial?.email ?? ""} />
          <TextField name="altPhone" label="Other phone" type="tel" defaultValue={initial?.altPhone ?? ""} />
          <SelectField name="leadSourceId" label="Source" defaultValue={initial?.leadSourceId ?? ""}>
            <option value="">Unknown</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <TextField name="tags" label="Tags" defaultValue={initial?.tags.join(", ") ?? ""} hint="Separate with commas, e.g. vip, annual" className="sm:col-span-2" />
        </div>

        {!editing && (
          <fieldset className="space-y-3 rounded-md border border-border p-3">
            <legend className="px-1 text-[13px] font-semibold">Service address</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="line1" label="Street address" className="sm:col-span-2" />
              <TextField name="line2" label="Unit / line 2" />
              <TextField name="city" label="City" defaultValue="" />
              <SelectField name="province" label="Province" defaultValue="PE">
                {PROVINCES.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
              <TextField name="postalCode" label="Postal code" />
              <TextField name="accessNotes" label="Access notes" placeholder="Gate code, dog, parking…" className="sm:col-span-2" />
            </div>
          </fieldset>
        )}

        {customFields.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {customFields.map((f) => {
              const v = initial?.customFields?.[f.key];
              const name = `cf_${f.key}`;
              if (f.type === "checkbox")
                return (
                  <label key={f.key} className="flex items-center gap-2 text-[13.5px]">
                    <Checkbox name={name} defaultChecked={v === true} /> {f.label}
                  </label>
                );
              if (f.type === "select")
                return (
                  <Field key={f.key} label={f.label} required={f.required}>
                    <Select name={name} defaultValue={(v as string) ?? ""}>
                      <option value="">—</option>
                      {f.options.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </Select>
                  </Field>
                );
              return (
                <Field key={f.key} label={f.label} required={f.required}>
                  <Input name={name} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} defaultValue={(v as string) ?? ""} />
                </Field>
              );
            })}
          </div>
        )}

        <div className="space-y-2 rounded-md bg-surface-2/60 p-3 text-[13px]">
          <p className="font-medium">Communication</p>
          <label className="flex items-center gap-2">
            <Checkbox name="smsOptIn" defaultChecked={initial?.smsOptIn ?? true} /> Appointment texts (reminders, on-the-way)
          </label>
          <label className="flex items-center gap-2">
            <Checkbox name="emailOptIn" defaultChecked={initial?.emailOptIn ?? true} /> Emails about their jobs and invoices
          </label>
          <label className="flex items-start gap-2">
            <Checkbox name="marketingConsent" defaultChecked={!!initial?.marketingConsentAt} className="mt-0.5" />
            <span>
              Agreed to receive promotions <span className="text-muted-foreground">(express consent under CASL — only tick if they said yes)</span>
            </span>
          </label>
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer ? footer(submit) : submit}</div>
    </ActionForm>
  );
}

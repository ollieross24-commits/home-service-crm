"use client";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton, useFormState } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { ChevronDown } from "lucide-react";
import { AddressField } from "@/components/crm/address-field";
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

/** Open "More details" when editing someone who already has something filled in there. */
function hasExtras(c: CustomerFormValues | undefined, defs: CustomFieldDef[]) {
  if (!c) return false;
  return !!(c.altPhone || c.leadSourceId || c.tags.length || defs.some((d) => c.customFields?.[d.key] != null && c.customFields[d.key] !== ""));
}

function CustomFieldInput({ f, v }: { f: CustomFieldDef; v: unknown }) {
  const name = `cf_${f.key}`;
  if (f.type === "checkbox")
    return (
      <label className="flex items-center gap-2 text-[13.5px]">
        <Checkbox name={name} defaultChecked={v === true} /> {f.label}
      </label>
    );
  if (f.type === "select")
    return (
      <Field label={f.label} required={f.required}>
        <Select name={name} defaultValue={(v as string) ?? ""}>
          <option value="">—</option>
          {f.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </Select>
      </Field>
    );
  return (
    <Field label={f.label} required={f.required}>
      <Input name={name} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} defaultValue={(v as string) ?? ""} />
    </Field>
  );
}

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
        <input type="hidden" name="type" value={type} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="firstName" label={type === "commercial" ? "Contact first name" : "First name"} defaultValue={initial?.firstName ?? ""} autoFocus />
          <TextField name="lastName" label="Last name" defaultValue={initial?.lastName ?? ""} />
          <label className="flex items-center gap-2 text-[13px] sm:col-span-2">
            <Checkbox checked={type === "commercial"} onCheckedChange={(v) => setType(v ? "commercial" : "residential")} /> This is a business
          </label>
          {type === "commercial" && <TextField name="companyName" label="Business name" defaultValue={initial?.companyName ?? ""} className="sm:col-span-2" />}
          <TextField name="phone" label="Phone" type="tel" defaultValue={initial?.phone ?? ""} />
          <TextField name="email" label="Email" type="email" defaultValue={initial?.email ?? ""} />
        </div>

        {!editing && <AddressField names={{}} />}

        {/* Required custom fields can't hide under "More details". */}
        {customFields.some((f) => f.required) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {customFields.filter((f) => f.required).map((f) => (
              <CustomFieldInput key={f.key} f={f} v={initial?.customFields?.[f.key]} />
            ))}
          </div>
        )}

        <details className="group rounded-md border border-border" open={editing && hasExtras(initial, customFields)}>
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2.5 text-[13px] font-medium">
            More details <span className="font-normal text-muted-foreground">(optional)</span>
            <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-4 border-t border-border p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="altPhone" label="Other phone" type="tel" defaultValue={initial?.altPhone ?? ""} />
              <SelectField name="leadSourceId" label="How they found you" defaultValue={initial?.leadSourceId ?? ""}>
                <option value="">Not sure</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
              {!editing && <TextField name="accessNotes" label="Access notes" placeholder="Gate code, dog, parking…" className="sm:col-span-2" />}
              <TextField name="tags" label="Tags" defaultValue={initial?.tags.join(", ") ?? ""} hint="Separate with commas, e.g. vip, annual" className="sm:col-span-2" />
              {customFields.filter((f) => !f.required).map((f) => (
                <CustomFieldInput key={f.key} f={f} v={initial?.customFields?.[f.key]} />
              ))}
            </div>
            <div className="space-y-2 text-[13px]">
              <p className="font-medium">Messages they get</p>
              <label className="flex items-center gap-2">
                <Checkbox name="smsOptIn" defaultChecked={initial?.smsOptIn ?? true} /> Appointment texts (reminders, on-the-way)
              </label>
              <label className="flex items-center gap-2">
                <Checkbox name="emailOptIn" defaultChecked={initial?.emailOptIn ?? true} /> Emails about their jobs and invoices
              </label>
              <label className="flex items-start gap-2">
                <Checkbox name="marketingConsent" defaultChecked={!!initial?.marketingConsentAt} className="mt-0.5" />
                <span>
                  Agreed to receive promotions <span className="text-muted-foreground">(express consent under CASL: only tick if they said yes)</span>
                </span>
              </label>
            </div>
          </div>
        </details>
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer ? footer(submit) : submit}</div>
    </ActionForm>
  );
}

"use client";
import { ActionForm, FormError, SubmitButton, useFormState } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { PROVINCES } from "@/lib/holidays";
import { centsToInput } from "@/lib/money";
import { createLeadAction, updateLeadAction } from "./actions";

export type LeadFormOptions = {
  sources: { id: string; name: string }[];
  stages: { id: string; name: string }[];
  members: { userId: string; name: string }[];
  services: { id: string; name: string }[];
};

export type LeadFormValues = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  sourceId: string | null;
  ownerId: string | null;
  estimatedValueCents: number | null;
  servicesInterested: string[];
  message: string | null;
};

function DuplicateRetry() {
  const { state, pending } = useFormState();
  if (state.ok !== false || !(state.data as { duplicate?: boolean } | undefined)?.duplicate) return null;
  return (
    <Alert tone="warning" title="Possible duplicate">
      {state.message}
      <div className="mt-2">
        <button type="submit" name="allowDuplicate" value="true" disabled={pending} className="text-[13px] font-medium text-primary hover:underline">
          Add the lead anyway
        </button>
      </div>
    </Alert>
  );
}

export function LeadForm({ opts, initial, onDone, defaultStageId }: { opts: LeadFormOptions; initial?: LeadFormValues; onDone?: () => void; defaultStageId?: string }) {
  const editing = !!initial;
  return (
    <ActionForm action={editing ? updateLeadAction : createLeadAction} onSuccess={onDone}>
      <div className="space-y-4 px-5 py-4">
        <FormError />
        <DuplicateRetry />
        {editing && <input type="hidden" name="id" value={initial.id} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="firstName" label="First name" defaultValue={initial?.firstName ?? ""} autoFocus />
          <TextField name="lastName" label="Last name" defaultValue={initial?.lastName ?? ""} />
          <TextField name="phone" label="Phone" type="tel" defaultValue={initial?.phone ?? ""} />
          <TextField name="email" label="Email" type="email" defaultValue={initial?.email ?? ""} />
          <TextField name="companyName" label="Company" defaultValue={initial?.companyName ?? ""} className="sm:col-span-2" />
          <TextField name="addressLine1" label="Address" defaultValue={initial?.addressLine1 ?? ""} className="sm:col-span-2" />
          <TextField name="city" label="City" defaultValue={initial?.city ?? ""} />
          <div className="grid grid-cols-2 gap-3">
            <SelectField name="province" label="Province" defaultValue={initial?.province ?? "PE"}>
              {PROVINCES.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code}
                </option>
              ))}
            </SelectField>
            <TextField name="postalCode" label="Postal code" defaultValue={initial?.postalCode ?? ""} />
          </div>
          <SelectField name="sourceId" label="Source" defaultValue={initial?.sourceId ?? ""}>
            <option value="">Unknown</option>
            {opts.sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          {!editing && (
            <SelectField name="stageId" label="Stage" defaultValue={defaultStageId ?? opts.stages[0]?.id}>
              {opts.stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField name="ownerId" label="Owner" defaultValue={initial?.ownerId ?? ""}>
            <option value="">Me</option>
            {opts.members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </SelectField>
          <TextField name="estimatedValue" label="Estimated value ($)" inputMode="decimal" defaultValue={centsToInput(initial?.estimatedValueCents)} />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Interested in</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {opts.services.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-[13.5px]">
                <Checkbox name="servicesInterested[]" value={s.name} defaultChecked={initial?.servicesInterested.includes(s.name)} /> {s.name}
              </label>
            ))}
          </div>
        </fieldset>
        <TextAreaField name="message" label="Notes" defaultValue={initial?.message ?? ""} rows={3} />
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
        <SubmitButton>{editing ? "Save lead" : "Add lead"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

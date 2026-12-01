"use client";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";
import { saveSiteAction } from "../actions";

export type SiteValues = { id?: string; name: string; hostCustomerId: string | null; addressLine1: string | null; city: string | null; contactName: string | null; contactPhone: string | null; contactEmail: string | null; accessNotes: string | null; status: string; commissionType: string; commissionPercent: string; flatMonthly: string; notes: string | null };

export function SiteForm({ hosts, initial, onDone }: { hosts: { id: string; name: string }[]; initial?: SiteValues; onDone?: () => void }) {
  const [type, setType] = useState(initial?.commissionType ?? "percent_gross");
  return (
    <ActionForm action={saveSiteAction} onSuccess={onDone}>
      <DialogBody>
        <FormError />
        {initial?.id && <input type="hidden" name="id" value={initial.id} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="name" label="Location name" placeholder="Downtown Gym lobby" defaultValue={initial?.name} required />
          <SelectField name="hostCustomerId" label="Host (business that lets you place machines)" defaultValue={initial?.hostCustomerId ?? ""}>
            <option value="">— none / add later —</option>
            {hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </SelectField>
          <TextField name="addressLine1" label="Street address" defaultValue={initial?.addressLine1 ?? ""} />
          <TextField name="city" label="Town" defaultValue={initial?.city ?? ""} />
          <TextField name="contactName" label="On-site contact" defaultValue={initial?.contactName ?? ""} />
          <TextField name="contactPhone" label="Contact phone" type="tel" defaultValue={initial?.contactPhone ?? ""} />
          <TextField name="contactEmail" label="Contact email" type="email" defaultValue={initial?.contactEmail ?? ""} />
          <SelectField name="status" label="Status" defaultValue={initial?.status ?? "active"}>
            <option value="active">Active</option>
            <option value="prospect">Prospect (no machine yet)</option>
            <option value="removed">Removed</option>
          </SelectField>
        </div>
        <fieldset className="rounded-lg border border-border p-3">
          <legend className="px-1 text-[13.5px] font-medium">Host&apos;s split</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField name="commissionType" label="How the host is paid" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="percent_gross">% of sales (before tax)</option>
              <option value="percent_net">% of profit (after product cost & fees)</option>
              <option value="flat_monthly">Flat monthly rent</option>
              <option value="none">Nothing</option>
            </SelectField>
            {type.startsWith("percent") && <TextField name="commissionPercent" label="Percent" inputMode="decimal" defaultValue={initial?.commissionPercent ?? ""} required />}
            {type === "flat_monthly" && <TextField name="flatMonthly" label="$ per month" inputMode="decimal" defaultValue={initial?.flatMonthly ?? ""} required />}
          </div>
        </fieldset>
        <TextAreaField name="accessNotes" label="Access notes" rows={2} placeholder="Hours, loading dock, who has the key…" defaultValue={initial?.accessNotes ?? ""} />
      </DialogBody>
      <DialogFooter>
        <SubmitButton>{initial?.id ? "Save" : "Add location"}</SubmitButton>
      </DialogFooter>
    </ActionForm>
  );
}

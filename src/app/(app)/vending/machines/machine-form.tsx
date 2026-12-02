"use client";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";
import { saveMachineAction } from "../actions";

import { KIND_LABEL } from "./labels";

export type MachineValues = { id?: string; name: string; kind: string; siteId: string | null; make: string | null; model: string | null; serial: string | null; paymentProvider: string | null; readerId: string | null; rentalCapacity: number | null; purchaseCost: string; purchasedOn: string | null; notes: string | null };

export function MachineForm({ sites, initial, onDone }: { sites: { id: string; name: string }[]; initial?: MachineValues; onDone?: () => void }) {
  const [kind, setKind] = useState(initial?.kind ?? "snack");
  return (
    <ActionForm action={saveMachineAction} onSuccess={onDone}>
      <DialogBody>
        <FormError />
        {initial?.id && <input type="hidden" name="id" value={initial.id} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="name" label="Name" placeholder="Lobby snack machine" defaultValue={initial?.name} required />
          <SelectField name="kind" label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KIND_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
          <SelectField name="siteId" label="Location" defaultValue={initial?.siteId ?? ""}>
            <option value="">In storage (not placed)</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <TextField name="paymentProvider" label="Card reader / platform" placeholder="Nayax, Cantaloupe…" defaultValue={initial?.paymentProvider ?? ""} />
          <TextField name="readerId" label="Card reader ID" placeholder="tmr_… or device serial" defaultValue={initial?.readerId ?? ""} hint="Card sales from this reader are added to the machine as they happen." />
          <TextField name="make" label="Make" defaultValue={initial?.make ?? ""} />
          <TextField name="model" label="Model" defaultValue={initial?.model ?? ""} />
          <TextField name="serial" label="Serial number" defaultValue={initial?.serial ?? ""} />
          {kind === "rental_kiosk" && <TextField name="rentalCapacity" label="Units it holds" type="number" min={0} defaultValue={initial?.rentalCapacity ?? ""} />}
          <TextField name="purchaseCost" label="What you paid ($)" inputMode="decimal" defaultValue={initial?.purchaseCost ?? ""} hint="Used for margins and payback" />
          <TextField name="purchasedOn" label="Bought on" type="date" defaultValue={initial?.purchasedOn ?? ""} />
        </div>
        <TextAreaField name="notes" label="Notes" rows={2} defaultValue={initial?.notes ?? ""} />
      </DialogBody>
      <DialogFooter>
        <SubmitButton>{initial?.id ? "Save" : "Add machine"}</SubmitButton>
      </DialogFooter>
    </ActionForm>
  );
}

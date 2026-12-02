"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Card, CardBody } from "@/components/ui/card";
import { BusinessMark } from "@/components/shell/business-switcher";
import { useFieldError } from "@/components/action-form";
import { addBusinessAction } from "../actions";
import { AddressFields, type AddressDefaults } from "@/components/address-fields";

const KINDS = [
  { key: "vending", label: "Vending & kiosks", text: "Machines, hosts, restocking, routes and host payouts." },
  { key: "exterior_cleaning", label: "Service business", text: "Quotes, scheduling, crews, recurring plans and getting paid." },
] as const;

function KindPicker() {
  const err = useFieldError("kind");
  return (
    <fieldset>
      <legend className="mb-2 text-[13.5px] font-medium">What does it do?</legend>
      <div className="space-y-2">
        {KINDS.map((k, i) => (
          <label key={k.key} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary-soft/40">
            <input type="radio" name="kind" value={k.key} defaultChecked={i === 0} className="mt-1 accent-[var(--primary)]" />
            <BusinessMark name={k.label} kind={k.key} />
            <span className="text-[13.5px]">
              <span className="block font-medium">{k.label}</span>
              <span className="text-muted-foreground">{k.text}</span>
            </span>
          </label>
        ))}
      </div>
      {err && <p className="mt-1 text-[12.5px] text-danger">{err[0]}</p>}
    </fieldset>
  );
}

export function AddBusinessForm({ address }: { address?: AddressDefaults }) {
  return (
    <Card>
      <CardBody>
        <ActionForm action={addBusinessAction} successToast={false} className="space-y-4">
          <FormError />
          <TextField name="name" label="Business name" placeholder="Island Snacks Vending" required autoFocus />
          <KindPicker />
          <fieldset className="space-y-3">
            <legend className="mb-1 text-[13.5px] font-medium">Business address</legend>
            <AddressFields defaults={address} />
          </fieldset>
          <SubmitButton className="w-full" size="lg">
            Create business
          </SubmitButton>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

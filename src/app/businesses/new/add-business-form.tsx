"use client";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Card, CardBody } from "@/components/ui/card";
import { useFieldError } from "@/components/action-form";
import { addBusinessAction } from "../actions";
import { AddressFields, type AddressDefaults } from "@/components/address-fields";
import { Alert } from "@/components/ui/misc";
import { AGENCY_INDUSTRY, INDUSTRIES } from "@/lib/industries";

export type ExtraCharge = { charged: false } | { charged: true; parentName: string; price: { amountCents: number; currency: string; interval: string } | null };

function TradePicker({ agency }: { agency: boolean }) {
  const err = useFieldError("industries");
  return (
    <fieldset>
      <legend className="mb-2 text-[13.5px] font-medium">What does it do?</legend>
      <div className="space-y-2">
        {[...INDUSTRIES, ...(agency ? [AGENCY_INDUSTRY] : [])].map((k) => (
          <label key={k.key} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary-soft/40">
            <input type="checkbox" name="industries[]" value={k.key} className="mt-1 accent-[var(--primary)]" />
            <span className="text-[13.5px]">
              <span className="block font-medium">{k.label}</span>
              <span className="text-muted-foreground">{k.description}</span>
            </span>
          </label>
        ))}
      </div>
      {err && <p className="mt-1 text-[12.5px] text-danger">{err[0]}</p>}
    </fieldset>
  );
}

const money = (cents: number, currency: string) => new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(cents / 100);

/**
 * A separate brand with its own customers, books and team. Another trade under the same name belongs in
 * Settings → Services & trades instead, so the form says so before anyone pays for a second business.
 */
export function AddBusinessForm({ address, charge, agency = false }: { address?: AddressDefaults; charge: ExtraCharge; agency?: boolean }) {
  const [ok, setOk] = useState(!charge.charged);
  return (
    <Card>
      <CardBody>
        <ActionForm action={addBusinessAction} successToast={false} className="space-y-4">
          <FormError />
          <Alert tone="info">Just offering another service under the same name? Add it as a trade in Settings → Services &amp; trades instead. It&apos;s included in your plan.</Alert>
          <TextField name="name" label="Business name" placeholder="Island Snacks Vending" required autoFocus />
          <TradePicker agency={agency} />
          <fieldset className="space-y-3">
            <legend className="mb-1 text-[13.5px] font-medium">Business address</legend>
            <AddressFields defaults={address} />
          </fieldset>
          {charge.charged && (
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-warning/50 bg-warning-soft/40 p-3 text-[13.5px]">
              <input type="checkbox" name="confirmCharge" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1 accent-[var(--primary)]" />
              <span>
                <span className="block font-medium">
                  Add the secondary plan{charge.price ? ` (${money(charge.price.amountCents, charge.price.currency)} a ${charge.price.interval})` : ""}
                </span>
                <span className="text-muted-foreground">It&apos;s billed on {charge.parentName}&apos;s subscription, on the same card. Archive the business any time to stop it.</span>
              </span>
            </label>
          )}
          <SubmitButton className="w-full" size="lg" disabled={!ok}>
            Create business
          </SubmitButton>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

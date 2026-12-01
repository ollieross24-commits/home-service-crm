"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { PROVINCES } from "@/lib/holidays";
import Link from "next/link";
import { INDUSTRIES } from "@/lib/industries";
import { createBusinessAction, createOwnerAccountAction } from "./actions";

const TIMEZONES = [
  ["America/Halifax", "Atlantic (Halifax, PEI)"],
  ["America/St_Johns", "Newfoundland"],
  ["America/Toronto", "Eastern"],
  ["America/Winnipeg", "Central"],
  ["America/Regina", "Saskatchewan"],
  ["America/Edmonton", "Mountain"],
  ["America/Vancouver", "Pacific"],
];

export function SetupForms({ step, defaultEmail }: { step: "account" | "business"; defaultEmail?: string }) {
  if (step === "account") {
    return (
      <ActionForm action={createOwnerAccountAction} className="space-y-4" successToast={false}>
        <div>
          <p className="text-[12px] font-medium uppercase tracking-wide text-primary">Step 1 of 2</p>
          <h1 className="mt-1 text-[18px] font-semibold">Create your account</h1>
          <p className="mt-1 text-[13.5px] text-muted-foreground">You&apos;ll own your business account and can invite your team. Joining someone else&apos;s team? Use the invitation link they sent you.</p>
        </div>
        <FormError />
        <TextField name="name" label="Your name" autoComplete="name" required autoFocus />
        <TextField name="email" label="Email" type="email" autoComplete="email" required />
        <TextField name="password" label="Password" type="password" autoComplete="new-password" hint="At least 10 characters." required />
        <SubmitButton className="w-full" size="lg">
          Continue
        </SubmitButton>
        <p className="text-center text-[13px] text-muted-foreground">
          Already have an account?{" "}
          <Link href="/login" className="text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </ActionForm>
    );
  }
  return (
    <ActionForm action={createBusinessAction} className="space-y-4" successToast={false}>
      <div>
        <p className="text-[12px] font-medium uppercase tracking-wide text-primary">Step 2 of 2</p>
        <h1 className="mt-1 text-[18px] font-semibold">About your business</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">You can change all of this later in Settings.</p>
      </div>
      <FormError />
      <TextField name="name" label="Business name" required autoFocus />
      <fieldset>
        <legend className="mb-1.5 text-[13.5px] font-medium">What does your business do?</legend>
        <p className="mb-2 text-[12.5px] text-muted-foreground">Run both? Pick one now and add the other as a separate business later.</p>
        <div className="space-y-2">
          {INDUSTRIES.map((i, n) => (
            <label key={i.key} className="flex items-start gap-2.5 rounded-lg border border-border p-3 text-[13.5px] has-[:checked]:border-primary has-[:checked]:bg-primary-soft/40">
              <input type="radio" name="industries[]" value={i.key} defaultChecked={n === 0} className="mt-0.5 size-4 accent-[var(--color-primary)]" />
              <span>
                <span className="font-medium">{i.label}</span>
                <span className="block text-muted-foreground">{i.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <SelectField name="province" label="Province" defaultValue="PE">
          {PROVINCES.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </SelectField>
        <SelectField name="timezone" label="Time zone" defaultValue="America/Halifax">
          {TIMEZONES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </SelectField>
      </div>
      <TextField name="phone" label="Business phone" type="tel" autoComplete="tel" />
      <TextField name="email" label="Business email" type="email" defaultValue={defaultEmail} />
      <SubmitButton className="w-full" size="lg">
        Create business
      </SubmitButton>
    </ActionForm>
  );
}

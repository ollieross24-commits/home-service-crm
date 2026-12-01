"use client";
import { PROVINCES } from "@/lib/provinces";
import Link from "next/link";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Alert } from "@/components/ui/misc";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { acceptInviteAction, signUpWithInviteAction } from "./actions";

export function InviteForms({ token, email, defaultName, signedInAs }: { token: string; email: string; defaultName: string; signedInAs: string | null }) {
  if (signedInAs) {
    if (signedInAs.toLowerCase() !== email.toLowerCase()) {
      return (
        <Alert tone="warning" title="You're signed in with a different email">
          This invitation is for {email}. Sign out, then open the link again.
        </Alert>
      );
    }
    return (
      <ActionForm action={acceptInviteAction} className="space-y-4" successToast={false}>
        <FormError />
        <input type="hidden" name="token" value={token} />
        <SelectField name="province" label="Province you work in" defaultValue="PE" hint="Decides which payroll tax and employment rules apply to you." required>
          {PROVINCES.map(([c, n]) => (
            <option key={c} value={c}>
                {n}
            </option>
          ))}
        </SelectField>
        <SubmitButton className="w-full" size="lg">
          Accept invitation
        </SubmitButton>
      </ActionForm>
    );
  }
  return (
    <ActionForm action={signUpWithInviteAction} className="space-y-4" successToast={false}>
      <FormError />
      <input type="hidden" name="token" value={token} />
      <Field label="Email">
        <Input value={email} readOnly disabled />
      </Field>
      <TextField name="name" label="Your name" defaultValue={defaultName} autoComplete="name" required autoFocus />
      <TextField name="password" label="Choose a password" type="password" autoComplete="new-password" hint="At least 10 characters." required />
      <SelectField name="province" label="Province you work in" defaultValue="PE" hint="Decides which payroll tax and employment rules apply to you." required>
        {PROVINCES.map(([c, n]) => (
          <option key={c} value={c}>
            {n}
          </option>
        ))}
      </SelectField>
      <SubmitButton className="w-full" size="lg">
        Create account & join
      </SubmitButton>
      <p className="text-center text-[13px] text-muted-foreground">
        Already have an account?{" "}
        <Link href={`/login?next=/invite/${token}`} className="text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </ActionForm>
  );
}

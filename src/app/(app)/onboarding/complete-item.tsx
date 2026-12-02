"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { completeOnboardingAction } from "./actions";

export function CompleteItem({ itemId, kind }: { itemId: string; kind: "agreement" | "video" | "task" }) {
  return (
    <ActionForm action={completeOnboardingAction} className="space-y-3">
      <input type="hidden" name="itemId" value={itemId} />
      {kind === "agreement" && (
        <TextField name="signedName" label="Type your full name to sign" required autoComplete="name" hint="This counts as your signature. We keep a copy of the text as you signed it." />
      )}
      <FormError />
      <SubmitButton className="w-full sm:w-auto">{kind === "agreement" ? "Sign" : kind === "video" ? "I watched it" : "Mark as done"}</SubmitButton>
    </ActionForm>
  );
}

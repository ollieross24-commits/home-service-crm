"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { giveAiAction } from "../actions";

export function GiveAi() {
  return (
    <ActionForm action={giveAiAction} resetOnSuccess className="space-y-3">
      <FormError />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <TextField name="email" label="Their Squall email" type="email" placeholder="name@example.com" required />
        <SubmitButton>Give the AI</SubmitButton>
      </div>
    </ActionForm>
  );
}

"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { INDUSTRIES } from "@/lib/industries";
import { saveIndustriesAction } from "./actions";

export function IndustriesForm({ current, canEdit }: { current: string[]; canEdit: boolean }) {
  return (
    <Card>
      <CardHeader title="Business type" description="Turns on the tools for each kind of work. You can run more than one." />
      <CardBody>
        <ActionForm action={saveIndustriesAction} className="space-y-3">
          <FormError />
          {INDUSTRIES.map((i) => (
            <label key={i.key} className="flex items-start gap-2.5 text-[13.5px]">
              <input type="checkbox" name="industries[]" value={i.key} defaultChecked={current.includes(i.key)} disabled={!canEdit} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                <span className="font-medium">{i.label}</span>
                <span className="block text-muted-foreground">{i.description}</span>
              </span>
            </label>
          ))}
          {canEdit && (
            <div className="flex justify-end">
              <SubmitButton>Save</SubmitButton>
            </div>
          )}
        </ActionForm>
      </CardBody>
    </Card>
  );
}

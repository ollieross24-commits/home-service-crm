"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import type { OrgSettings } from "@/server/db/schema/core";
import { saveOperationsAction } from "../actions";

export function OperationsForm({ settings, canEdit }: { settings: OrgSettings; canEdit: boolean }) {
  return (
    <ActionForm action={saveOperationsAction}>
      <Card>
        <CardHeader title="Scheduling & billing" description="Rules applied when booking jobs and issuing estimates and invoices." />
        <CardBody>
          <FormError />
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <SelectField name="bookingIntervalMinutes" label="Booking interval" defaultValue={String(settings.bookingIntervalMinutes ?? 30)}>
              <option value="15">15 minutes</option>
              <option value="30">30 minutes</option>
              <option value="60">60 minutes</option>
            </SelectField>
            <TextField name="defaultTravelBufferMinutes" label="Travel buffer between jobs (minutes)" type="number" min={0} defaultValue={settings.defaultTravelBufferMinutes ?? 15} />
            <TextField name="minJobPrice" label="Minimum job price ($)" type="number" min={0} step="0.01" defaultValue={((settings.minJobPriceCents ?? 0) / 100).toFixed(2)} />
            <TextField name="minJobDurationMinutes" label="Minimum job length (minutes)" type="number" min={0} defaultValue={settings.minJobDurationMinutes ?? 0} />
            <TextField name="minBookingNoticeHours" label="Minimum notice for customer self-booking (hours)" type="number" min={0} defaultValue={settings.minBookingNoticeHours ?? 24} />
            <TextField name="estimateValidDays" label="Estimates valid for (days)" type="number" min={1} defaultValue={settings.estimateValidDays ?? 30} />
            <TextField name="invoiceDueDays" label="Invoices due after (days)" type="number" min={0} defaultValue={settings.invoiceDueDays ?? 14} />
            <TextField name="googleReviewUrl" label="Google review link" type="url" defaultValue={settings.googleReviewUrl ?? ""} placeholder="https://g.page/r/…/review" hint="Sent to customers when asking for a review." />
            <TextAreaField name="paymentInstructions" label="How to pay (other than card)" defaultValue={settings.paymentInstructions ?? ""} rows={3} className="sm:col-span-2" hint="Shown on invoices, e.g. Interac e-Transfer to pay@rosswashespei.ca (auto-deposit on)." />
            <TextAreaField name="confirmationTerms" label="Job confirmation terms" defaultValue={settings.confirmationTerms ?? ""} rows={5} className="sm:col-span-2" hint="Customers see and accept these when confirming a booking." />
          </fieldset>
        </CardBody>
        {canEdit && (
          <CardFooter>
            <SubmitButton>Save settings</SubmitButton>
          </CardFooter>
        )}
      </Card>
    </ActionForm>
  );
}

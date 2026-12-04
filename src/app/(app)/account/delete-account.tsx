"use client";
import { useState } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { deleteAccountAction } from "./delete-actions";

/** Erases the person's sign-in and personal details for good. */
export function DeleteAccount({ removed, blockedBy, staffOwner }: { removed: string[]; blockedBy: string[]; staffOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const blocked = blockedBy.length > 0 || staffOwner;
  return (
    <Card className="border-danger/40">
      <CardHeader title="Delete my account" description="Erases your sign-in, name and email from Squall. This can't be undone." />
      <CardBody className="space-y-3 text-[13.5px]">
        <p>Work you did inside a business, like jobs, notes and pay stubs, stays with that business under &ldquo;Deleted user&rdquo;, because the business may need to keep it.</p>
        {removed.length > 0 && (
          <Alert tone="warning">
            You&apos;re the only person in {removed.join(", ")}. {removed.length === 1 ? "That business is" : "Those businesses are"} deleted too, with all customers, jobs, invoices and files, and the Squall subscription stops. Download anything you want to keep first.
          </Alert>
        )}
        {blockedBy.length > 0 && <Alert tone="danger">You&apos;re the only owner of {blockedBy.join(", ")}. Make someone else an owner on the Team page, or delete the business in Settings, then come back.</Alert>}
        {staffOwner && <Alert tone="danger">You&apos;re a Squall platform owner. Add another owner in Squall admin first.</Alert>}
        {!open ? (
          <Button variant="danger-ghost" disabled={blocked} onClick={() => setOpen(true)}>
            Delete my account
          </Button>
        ) : (
          <ActionForm action={deleteAccountAction} successToast={false}>
            <FormError />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="password" label="Your password" type="password" autoComplete="current-password" required />
              <TextField name="confirm" label="Type DELETE to confirm" autoComplete="off" required />
            </div>
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Keep my account
              </Button>
              <SubmitButton variant="danger">Delete my account for good</SubmitButton>
            </div>
          </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}

"use client";
import { useState } from "react";
import Link from "next/link";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { deleteBusinessAction } from "../account/delete-actions";

/** Owner-only: removes the whole business and everything in it. */
export function DeleteBusiness({ name, platformOwner }: { name: string; platformOwner: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="border-danger/40">
      <CardHeader title="Delete this business" description="Removes every customer, lead, job, estimate, invoice, payment record, file and message in this business, and everyone's access to it. This can't be undone." />
      <CardBody className="space-y-3 text-[13.5px]">
        <p>
          Your Squall subscription stops right away. Download what you need to keep first:{" "}
          <a href="/api/export/customers" className="text-primary hover:underline">
            customers
          </a>
          ,{" "}
          <a href="/api/export/leads" className="text-primary hover:underline">
            leads
          </a>{" "}
          and{" "}
          <a href="/api/export/journal" className="text-primary hover:underline">
            the books
          </a>
          . Tax law may require you to keep payroll and sales records for several years. To only leave this business yourself, use{" "}
          <Link href="/account" className="text-primary hover:underline">
            Account
          </Link>
          .
        </p>
        {platformOwner ? (
          <p className="text-muted-foreground">This is the platform owner&apos;s own business, so it can&apos;t be deleted here.</p>
        ) : !open ? (
          <Button variant="danger-ghost" onClick={() => setOpen(true)}>
            Delete this business
          </Button>
        ) : (
          <ActionForm action={deleteBusinessAction} successToast={false}>
            <FormError />
            <TextField name="name" label={`Type ${name} to confirm`} autoComplete="off" required />
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Keep the business
              </Button>
              <SubmitButton variant="danger">Delete everything for good</SubmitButton>
            </div>
          </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}

"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { CustomerForm, type CustomFieldDef } from "./customer-form";

export function NewCustomerButton({ sources, customFields, openInitially }: { sources: { id: string; name: string }[]; customFields: CustomFieldDef[]; openInitially?: boolean }) {
  const [open, setOpen] = useState(!!openInitially);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus /> New customer
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="New customer" size="lg">
          <CustomerForm sources={sources} customFields={customFields} footer={(submit) => (
            <>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              {submit}
            </>
          )} />
        </DialogContent>
      </Dialog>
    </>
  );
}

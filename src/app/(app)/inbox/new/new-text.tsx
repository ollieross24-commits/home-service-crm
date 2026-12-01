"use client";
import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextAreaField, TextField } from "@/components/form-fields";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { formatPhone } from "@/lib/phone";
import { deleteTemplateAction, saveTemplateAction, sendAction } from "../actions";

export function NewText({ customer, phone, templates, showTemplates }: { customer: { id: string; name: string; phone: string | null; optedOut: boolean } | null; phone: string; templates: { id: string; name: string; body: string }[]; showTemplates: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="h-full space-y-4 overflow-y-auto p-4 sm:p-6">
      <Link href="/inbox" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "md:hidden")}>
        <ArrowLeft /> Inbox
      </Link>
      <Card>
        <CardHeader title={customer ? `Text ${customer.name}` : "New text"} />
        <CardBody>
          {customer?.optedOut ? (
            <Alert tone="warning">{customer.name} replied STOP and can&apos;t be texted until they text START.</Alert>
          ) : customer && !customer.phone ? (
            <Alert tone="warning">{customer.name} has no phone number on file.</Alert>
          ) : (
            <ActionForm action={sendAction} successToast={false} className="space-y-3">
              <FormError />
              {customer ? (
                <>
                  <input type="hidden" name="customerId" value={customer.id} />
                  <p className="text-[13.5px] text-muted-foreground">To {formatPhone(customer.phone)}</p>
                </>
              ) : (
                <TextField name="phone" label="Mobile number" defaultValue={phone} placeholder="(902) 555-0100" inputMode="tel" required autoFocus />
              )}
              <TextAreaField name="body" label="Message" rows={4} required autoFocus={!!customer} />
              <div className="flex justify-end">
                <SubmitButton>Send text</SubmitButton>
              </div>
            </ActionForm>
          )}
        </CardBody>
      </Card>
      <Card id="replies">
        <CardHeader title="Saved replies" description="Reusable texts for common answers." />
        {templates.length > 0 && (
          <ul className="divide-y divide-border border-b border-border">
            {templates.map((t) => (
              <li key={t.id} className="flex items-start gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium">{t.name}</p>
                  <p className="whitespace-pre-wrap text-[13px] text-muted-foreground">{t.body}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${t.name}`}
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await deleteTemplateAction(t.id);
                      r.ok ? toast.success("Deleted") : toast.error(r.message);
                      router.refresh();
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <CardBody>
          <ActionForm action={saveTemplateAction} resetOnSuccess onSuccess={() => router.refresh()} className="space-y-3">
            <FormError />
            <TextField id="template-name" name="name" label="Name" placeholder="On our way" required autoFocus={showTemplates} />
            <TextAreaField id="template-body" name="body" label="Text" rows={3} required />
            <div className="flex justify-end">
              <SubmitButton variant="secondary">Add saved reply</SubmitButton>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </div>
  );
}

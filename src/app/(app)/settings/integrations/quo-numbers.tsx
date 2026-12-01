"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatPhone } from "@/lib/phone";
import { saveNumberAction } from "./actions";

export function QuoNumbers({ numbers, canManage }: { numbers: { id: string; e164: string; providerNumberId: string | null; label: string | null; active: boolean }[]; canManage: boolean }) {
  return (
    <Card>
      <CardHeader title="Texting numbers" description="The Quo number customers text. Incoming texts to it land in the Inbox; replies go out from it." />
      {numbers.length > 0 && (
        <ul className="divide-y divide-border border-b border-border">
          {numbers.map((n) => (
            <li key={n.id} className="flex items-center gap-3 px-5 py-3 text-[14px]">
              <span className="font-medium tabular">{formatPhone(n.e164)}</span>
              {n.label && <span className="text-muted-foreground">{n.label}</span>}
              {n.providerNumberId && <span className="text-[12px] text-subtle-foreground">{n.providerNumberId}</span>}
              <span className="ml-auto">{n.active ? <Badge tone="success">Active</Badge> : <Badge>Off</Badge>}</span>
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <CardBody>
          <ActionForm action={saveNumberAction} resetOnSuccess>
            <FormError />
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField name="phone" label="Quo phone number" placeholder="(902) 555-0100" required />
              <TextField name="providerNumberId" label="Quo number ID (optional)" placeholder="PN…" hint="From Quo's API; used when sending." />
              <TextField name="label" label="Label" placeholder="Main line" />
            </div>
            <div className="mt-3 flex justify-end">
              <SubmitButton>Add number</SubmitButton>
            </div>
          </ActionForm>
        </CardBody>
      )}
    </Card>
  );
}

"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextAreaField, TextField } from "@/components/form-fields";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { AgreementText } from "@/components/crm/agreement-text";
import { saveTemplateAction } from "../actions-agreements";

const FIELDS = ["business_name", "company_legal_name", "company_contact", "company_address", "jurisdiction", "customer_name", "customer_contact", "address", "services", "frequency", "start_date", "term_months", "visits", "visits_list", "price_per_visit", "plan_savings", "savings_line", "contract_value", "billing", "payment_terms", "renewal", "renewal_notice_days", "discount_repayment", "in_person_fee", "scope_list", "scope_access", "scope_attention", "insurance_clause", "touchups_clause", "touchups_pricing", "touchups_payment", "touchups_access", "inperson_clause"];

type T = { id: string; name: string; body: string; version: number; isDefault: boolean; kind: string | null };

const STAFF_FIELDS = ["company_legal_name", "business_name", "employee_name", "start_date", "supervisor", "employment_type", "hours_per_week", "wage_line", "pay_schedule", "commission_terms", "territory", "jurisdiction", "dispute_resolution", "company_address", "minor_clause"];

export function Templates({ templates, canEdit, legalNote, staffNote }: { templates: T[]; canEdit: boolean; legalNote: string; staffNote: string }) {
  const [selected, setSelected] = useState<T | "new">(templates[0]);
  const t = selected === "new" ? null : selected;
  const [body, setBody] = useState(t?.body ?? "");
  return (
    <div className="space-y-4">
      <p className="rounded-md border border-border bg-muted/40 p-3 text-[12.5px] text-muted-foreground">
        <strong className="text-foreground">Before you use these:</strong> {t?.kind?.startsWith("staff_") ? staffNote : legalNote}{t?.kind?.startsWith("staff_") ? " Employee agreements fill in from the form on each team member's profile, and a minor's agreement is co-signed by a parent or guardian." : " The visit days and the price of each visit fill in from the plan, and the agreement is booked on your calendar when you send it."}
      </p>
      <div className="flex flex-wrap gap-2">
        {templates.map((x) => (
          <Button
            key={x.id}
            variant={t?.id === x.id ? "subtle" : "ghost"}
            onClick={() => {
              setSelected(x);
              setBody(x.body);
            }}
          >
            {x.name} {x.isDefault && <Badge tone="primary">Default</Badge>}
          </Button>
        ))}
        {canEdit && (
          <Button
            variant="secondary"
            onClick={() => {
              setSelected("new");
              setBody(templates.find((x) => x.isDefault)?.body ?? "");
            }}
          >
            <Plus /> New template
          </Button>
        )}
      </div>
      <ActionForm action={saveTemplateAction} key={t?.id ?? "new"}>
        <Card>
          <CardHeader title={t ? `${t.name} · version ${t.version}` : "New template"} description="Editing creates a new version. Agreements already sent or signed keep the exact text the customer saw." />
          <CardBody className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <FormError />
              {t && <input type="hidden" name="id" value={t.id} />}
              <TextField name="name" label="Name" defaultValue={t?.name ?? ""} required disabled={!canEdit} />
              <TextAreaField name="body" label="Agreement text" value={body} onChange={(e) => setBody(e.target.value)} rows={22} className="font-mono" disabled={!canEdit} />
              <p className="text-[12px] text-muted-foreground">
                Merge fields: {(t?.kind?.startsWith("staff_") ? STAFF_FIELDS : FIELDS).map((f) => `{{${f}}}`).join(" ")}. Use # and ## for headings, - for bullets, **bold**.
              </p>
              {!t?.kind?.startsWith("staff_") && (
                <label className="flex items-center gap-2 text-[13.5px]">
                  <Checkbox name="isDefault" defaultChecked={t?.isDefault ?? false} disabled={!canEdit} /> Use for new plans
                </label>
              )}
            </div>
            <div className="rounded-md border border-border bg-background p-4">
              <p className="mb-2 text-[12px] font-medium text-muted-foreground">Preview</p>
              <AgreementText body={body} />
            </div>
          </CardBody>
          {canEdit && (
            <CardFooter>
              <SubmitButton>Save template</SubmitButton>
            </CardFooter>
          )}
        </Card>
      </ActionForm>
    </div>
  );
}

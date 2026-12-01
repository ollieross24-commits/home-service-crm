"use client";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { PROVINCES } from "@/lib/holidays";
import { saveCompanyAction } from "./actions";

type Org = {
  name: string; legalName: string | null; email: string | null; phone: string | null; website: string | null;
  addressLine1: string | null; addressLine2: string | null; city: string | null; province: string; postalCode: string | null;
  timezone: string; taxNumber: string | null; logoUrl: string | null; branding: { primaryColor?: string };
};

export function CompanyForm({ org, canEdit }: { org: Org; canEdit: boolean }) {
  return (
    <ActionForm action={saveCompanyAction}>
      <Card>
        <CardHeader title="Company details" description="Shown on estimates, invoices, agreements and customer emails." />
        <CardBody className="space-y-4">
          <FormError />
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <TextField name="name" label="Business name" defaultValue={org.name} required />
            <TextField name="legalName" label="Legal name" defaultValue={org.legalName ?? ""} />
            <TextField name="email" label="Email" type="email" defaultValue={org.email ?? ""} />
            <TextField name="phone" label="Phone" type="tel" defaultValue={org.phone ?? ""} />
            <TextField name="website" label="Website" type="url" defaultValue={org.website ?? ""} placeholder="https://" />
            <TextField name="taxNumber" label="Tax number (optional, shown on invoices)" defaultValue={org.taxNumber ?? ""} placeholder="123456789 RT0001" />
            <TextField name="addressLine1" label="Address" defaultValue={org.addressLine1 ?? ""} className="sm:col-span-2" />
            <TextField name="addressLine2" label="Address line 2" defaultValue={org.addressLine2 ?? ""} className="sm:col-span-2" />
            <TextField name="city" label="City" defaultValue={org.city ?? ""} />
            <div className="grid grid-cols-2 gap-3">
              <SelectField name="province" label="Province" defaultValue={org.province}>
                {PROVINCES.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code}
                  </option>
                ))}
              </SelectField>
              <TextField name="postalCode" label="Postal code" defaultValue={org.postalCode ?? ""} />
            </div>
            <SelectField name="timezone" label="Time zone" defaultValue={org.timezone}>
              <option value="America/Halifax">Atlantic (Halifax, PEI)</option>
              <option value="America/St_Johns">Newfoundland</option>
              <option value="America/Toronto">Eastern</option>
              <option value="America/Winnipeg">Central</option>
              <option value="America/Regina">Saskatchewan</option>
              <option value="America/Edmonton">Mountain</option>
              <option value="America/Vancouver">Pacific</option>
            </SelectField>
            <TextField name="logoUrl" label="Logo URL" type="url" defaultValue={org.logoUrl ?? ""} hint="Logo upload arrives with file storage; paste a hosted image link for now." />
            <TextField name="primaryColor" label="Brand color" type="color" defaultValue={org.branding.primaryColor ?? "#0e7490"} className="w-32" />
          </fieldset>
        </CardBody>
        {canEdit && (
          <CardFooter>
            <SubmitButton>Save changes</SubmitButton>
          </CardFooter>
        )}
      </Card>
    </ActionForm>
  );
}

"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Alert } from "@/components/ui/misc";
import { saveTaxAction } from "../actions";

type Rate = { id: string; name: string; rateBps: number; isDefault: boolean; active: boolean };

export function TaxRates({ rates, canEdit }: { rates: Rate[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<Rate | "new" | null>(null);
  const r = editing === "new" ? null : editing;
  return (
    <div className="space-y-4">
      <Alert tone="info">
        Tax rates are applied to estimates and invoices. PEI uses 15% HST. Changing a rate never changes invoices already issued — each invoice keeps the rate it was issued with.
      </Alert>
      <Card>
        <CardHeader
          title="Tax rates"
          actions={
            canEdit && (
              <Button size="sm" variant="secondary" onClick={() => setEditing("new")}>
                <Plus /> Add rate
              </Button>
            )
          }
        />
        <Table>
          <THead>
            <TR>
              <TH>Name</TH>
              <TH>Rate</TH>
              <TH>Status</TH>
              <TH className="w-10" />
            </TR>
          </THead>
          <TBody>
            {rates.map((t) => (
              <TR key={t.id}>
                <TD className="font-medium">
                  {t.name} {t.isDefault && <Badge tone="primary" className="ml-1.5">Default</Badge>}
                </TD>
                <TD className="tabular">{(t.rateBps / 100).toFixed(2)}%</TD>
                <TD>{t.active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                <TD>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                      <Pencil />
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={r ? `Edit ${r.name}` : "Add tax rate"} size="sm">
            <ActionForm action={saveTaxAction} onSuccess={() => setEditing(null)}>
              <DialogBody>
                <FormError />
                {r && <input type="hidden" name="id" value={r.id} />}
                <TextField name="name" label="Name" defaultValue={r?.name ?? ""} placeholder="HST" required />
                <TextField name="ratePercent" label="Rate (%)" type="number" step="0.001" min={0} max={100} defaultValue={r ? r.rateBps / 100 : ""} required />
                <label className="flex items-center gap-2 text-[13.5px]">
                  <Checkbox name="isDefault" defaultChecked={r?.isDefault ?? false} /> Default for new estimates and invoices
                </label>
                <label className="flex items-center gap-2 text-[13.5px]">
                  <Checkbox name="active" defaultChecked={r?.active ?? true} /> Active
                </label>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton>Save</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

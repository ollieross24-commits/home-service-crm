"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { centsToInput, formatMoney } from "@/lib/money";
import type { ServiceRow } from "@/server/domain/pricebook";
import { saveCategoryAction, saveServiceAction } from "../catalog-actions";

const UNITS = { flat: "Flat rate", each: "Each", hour: "Per hour", sqft: "Per sq ft", linear_ft: "Per linear ft", window: "Per window", story: "Per storey" } as const;

export function PriceBook({ services, categories, taxes, canEdit }: { services: ServiceRow[]; categories: { id: string; name: string }[]; taxes: { id: string; name: string }[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<ServiceRow | "new" | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const s = editing === "new" ? null : editing;
  return (
    <Card>
      <CardHeader
        title="Price book"
        description="Services you offer, with default prices and how long they take. Estimates and jobs start from these."
        actions={
          canEdit && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setCatOpen(true)}>
                <Plus /> Category
              </Button>
              <Button size="sm" onClick={() => setEditing("new")}>
                <Plus /> Service
              </Button>
            </>
          )
        }
      />
      {services.length === 0 ? (
        <EmptyState title="No services yet" />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Service</TH>
              <TH className="hidden md:table-cell">Category</TH>
              <TH className="text-right">Price</TH>
              <TH className="hidden sm:table-cell text-right">Time</TH>
              <TH className="hidden sm:table-cell">Tax</TH>
              <TH className="w-10" />
            </TR>
          </THead>
          <TBody>
            {services.map((sv) => (
              <TR key={sv.id} className={sv.active ? "" : "opacity-50"}>
                <TD>
                  <span className="flex items-center gap-2 font-medium">
                    <span className="size-2.5 rounded-full" style={{ background: sv.color ?? "#94a3b8" }} />
                    {sv.name}
                    {!sv.active && <Badge>Hidden</Badge>}
                  </span>
                  {sv.description && <p className="max-w-md truncate text-[12.5px] text-muted-foreground">{sv.description}</p>}
                </TD>
                <TD className="hidden text-muted-foreground md:table-cell">{sv.categoryName ?? "—"}</TD>
                <TD className="text-right tabular">
                  {sv.defaultPriceCents ? formatMoney(sv.defaultPriceCents) : <span className="text-muted-foreground">Quote</span>}
                  <span className="block text-[11.5px] text-muted-foreground">{UNITS[sv.unit]}</span>
                </TD>
                <TD className="hidden text-right tabular text-muted-foreground sm:table-cell">{sv.defaultDurationMinutes} min</TD>
                <TD className="hidden text-muted-foreground sm:table-cell">{sv.taxable ? "Taxable" : "Exempt"}</TD>
                <TD>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${sv.name}`} onClick={() => setEditing(sv)}>
                      <Pencil />
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={s ? `Edit ${s.name}` : "New service"} size="lg">
            <ActionForm action={saveServiceAction} onSuccess={() => setEditing(null)}>
              <DialogBody>
                <FormError />
                {s && <input type="hidden" name="id" value={s.id} />}
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="name" label="Name" defaultValue={s?.name ?? ""} required className="sm:col-span-2" />
                  <TextAreaField name="description" label="Description (shown to customers)" defaultValue={s?.description ?? ""} rows={2} className="sm:col-span-2" />
                  <SelectField name="categoryId" label="Category" defaultValue={s?.categoryId ?? ""}>
                    <option value="">None</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField name="unit" label="Priced" defaultValue={s?.unit ?? "flat"}>
                    {Object.entries(UNITS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </SelectField>
                  <TextField name="defaultPrice" label="Default price ($)" inputMode="decimal" defaultValue={centsToInput(s?.defaultPriceCents ?? 0)} hint="0 = priced per quote" />
                  <TextField name="defaultDurationMinutes" label="Typical time (minutes)" type="number" min={0} step={15} defaultValue={s?.defaultDurationMinutes ?? 60} />
                  <TextField name="color" label="Calendar color" type="color" defaultValue={s?.color ?? "#0e7490"} className="w-32" />
                  <SelectField name="taxRateId" label="Tax rate" defaultValue={s?.taxRateId ?? ""}>
                    <option value="">Default rate</option>
                    {taxes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <div className="flex gap-6">
                  <label className="flex items-center gap-2 text-[13.5px]">
                    <Checkbox name="taxable" defaultChecked={s?.taxable ?? true} /> Taxable
                  </label>
                  <label className="flex items-center gap-2 text-[13.5px]">
                    <Checkbox name="active" defaultChecked={s?.active ?? true} /> Available
                  </label>
                </div>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton>Save service</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={catOpen} onOpenChange={setCatOpen}>
        <DialogContent title="New category" size="sm">
          <ActionForm action={saveCategoryAction} onSuccess={() => setCatOpen(false)}>
            <DialogBody>
              <FormError />
              <TextField name="name" label="Name" required />
            </DialogBody>
            <DialogFooter>
              <SubmitButton>Add category</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

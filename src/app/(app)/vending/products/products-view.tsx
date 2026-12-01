"use client";
import { useState } from "react";
import { PackagePlus, Pencil, Plus, ClipboardCheck } from "lucide-react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { adjustStockAction, receiveStockAction, saveProductAction } from "../actions";

type Row = { id: string; name: string; sku: string | null; category: string | null; unitCost: string; price: string; unitCostCents: number; priceCents: number; caseSize: number; reorderPoint: number; active: boolean; onHand: number; inMachines: number };

export function ProductsView({ rows, canManage }: { rows: Row[]; canManage: boolean }) {
  const [edit, setEdit] = useState<Row | "new" | null>(null);
  const [receive, setReceive] = useState<Row | null>(null);
  const [count, setCount] = useState<Row | null>(null);
  const e = edit === "new" ? null : edit;
  const margin = (r: Row) => (r.priceCents ? Math.round(((r.priceCents / 1.15 - r.unitCostCents) / (r.priceCents / 1.15)) * 100) : null);
  return (
    <Card>
      <CardHeader
        title={`Products · ${rows.filter((r) => r.active).length}`}
        description="Margin is worked out on the price before 15% HST."
        actions={
          canManage && (
            <Button size="sm" onClick={() => setEdit("new")}>
              <Plus /> Add product
            </Button>
          )
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="No products yet" description="Add the chips, bars and drinks you stock." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Product</TH>
              <TH className="text-right">Cost</TH>
              <TH className="text-right">Price</TH>
              <TH className="hidden text-right sm:table-cell">Margin</TH>
              <TH className="text-right">Warehouse</TH>
              <TH className="hidden text-right md:table-cell">In machines</TH>
              {canManage && <TH className="w-1" />}
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className={r.active ? "" : "opacity-50"}>
                <TD>
                  <span className="font-medium">{r.name}</span>
                  {r.category && <span className="ml-1.5 text-[12px] text-muted-foreground">{r.category}</span>}
                  {!r.active && <Badge className="ml-1.5">inactive</Badge>}
                </TD>
                <TD className="text-right tabular">{formatMoney(r.unitCostCents)}</TD>
                <TD className="text-right tabular">{formatMoney(r.priceCents)}</TD>
                <TD className="hidden text-right tabular sm:table-cell">{margin(r) != null ? `${margin(r)}%` : "—"}</TD>
                <TD className="text-right tabular">
                  {r.onHand}
                  {r.reorderPoint > 0 && r.onHand <= r.reorderPoint && <Badge tone="warning" className="ml-1.5">reorder</Badge>}
                  {r.onHand < 0 && <Badge tone="danger" className="ml-1.5">count</Badge>}
                </TD>
                <TD className="hidden text-right tabular md:table-cell">{r.inMachines}</TD>
                {canManage && (
                  <TD className="whitespace-nowrap">
                    <Button size="icon-sm" variant="ghost" aria-label={`Receive ${r.name}`} onClick={() => setReceive(r)}>
                      <PackagePlus />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Count ${r.name}`} onClick={() => setCount(r)}>
                      <ClipboardCheck />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => setEdit(r)}>
                      <Pencil />
                    </Button>
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={e ? `Edit ${e.name}` : "Add product"}>
            <ActionForm action={saveProductAction} onSuccess={() => setEdit(null)}>
              <DialogBody>
                <FormError />
                {e && <input type="hidden" name="id" value={e.id} />}
                <TextField name="name" label="Name" defaultValue={e?.name} required />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="category" label="Category" placeholder="Chips, Candy, Drinks…" defaultValue={e?.category ?? ""} />
                  <TextField name="sku" label="SKU / UPC" defaultValue={e?.sku ?? ""} />
                  <TextField name="unitCost" label="Your cost per unit ($)" inputMode="decimal" defaultValue={e?.unitCost ?? ""} required />
                  <TextField name="price" label="Selling price ($, incl. tax)" inputMode="decimal" defaultValue={e?.price ?? ""} required />
                  <TextField name="caseSize" label="Units per case" type="number" min={1} defaultValue={e?.caseSize ?? 1} />
                  <TextField name="reorderPoint" label="Reorder when warehouse has" type="number" min={0} defaultValue={e?.reorderPoint ?? 0} />
                </div>
                {e && (
                  <label className="flex items-center gap-2 text-[13.5px]">
                    <Checkbox name="active" defaultChecked={e.active} /> Active
                  </label>
                )}
              </DialogBody>
              <DialogFooter>
                <SubmitButton>Save</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={!!receive} onOpenChange={(o) => !o && setReceive(null)}>
        {receive && (
          <DialogContent title={`Receive ${receive.name}`} description="Record the expense separately under Expenses (category Vending products).">
            <ActionForm action={receiveStockAction} onSuccess={() => setReceive(null)}>
              <DialogBody>
                <FormError />
                <input type="hidden" name="productId" value={receive.id} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextField name="cases" label={`Cases (${receive.caseSize}/case)`} type="number" min={0} defaultValue={1} />
                  <TextField name="units" label="Loose units" type="number" min={0} defaultValue={0} />
                  <TextField name="costPerUnit" label="Cost per unit ($)" inputMode="decimal" defaultValue={receive.unitCost} />
                </div>
              </DialogBody>
              <DialogFooter>
                <SubmitButton>Add to stock</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={!!count} onOpenChange={(o) => !o && setCount(null)}>
        {count && (
          <DialogContent title={`Count ${count.name}`} description={`The system thinks there are ${count.onHand} in the warehouse.`}>
            <ActionForm action={adjustStockAction} onSuccess={() => setCount(null)}>
              <DialogBody>
                <FormError />
                <input type="hidden" name="productId" value={count.id} />
                <TextField name="countedOnHand" label="Actually on the shelf" type="number" min={0} required />
                <TextField name="note" label="Note" />
              </DialogBody>
              <DialogFooter>
                <SubmitButton>Save count</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}

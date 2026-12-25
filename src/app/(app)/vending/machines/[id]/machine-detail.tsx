"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Pencil, Plus, Printer, Save, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import { addRevenueAction, importRevenueAction, recordVisitAction, saveSlotsAction, sellMachineAction, setMachineStatusAction } from "../../actions";
import { MachineForm, type MachineValues } from "../machine-form";
import { formatDay } from "@/lib/dates";
import { codeWords } from "@/lib/code-words";

type Slot = { id: string; code: string; productId: string | null; productName: string | null; capacity: number; level: number; price: string; effectivePriceCents: number };
type Props = {
  today: string;
  routeStopId: string | null;
  perms: { manage: boolean; service: boolean; sell: boolean };
  machine: MachineValues & { id: string; code: string; status: string; soldOn: string | null; salePriceCents: number | null; purchaseCostCents: number | null; saleInvoiceId: string | null };
  qr: { url: string; svg: string; png: string };
  sites: { id: string; name: string }[];
  products: { id: string; name: string; priceCents: number }[];
  buyers: { id: string; name: string }[];
  slots: Slot[];
  visits: { id: string; at: string; unitsSold: number; expectedCents: number; cashCents: number; notes: string | null }[];
  revenue: { id: string; channel: string; period: string; grossCents: number; feesCents: number; transactions: number | null; unitsLost: number | null; source: string }[];
  reports: { id: string; kind: string; slotCode: string | null; message: string | null; status: string; resolution: string | null; refund: boolean; at: string }[];
};

const CHANNEL = { cash: "Cash (visit)", card: "Card / cashless", rental: "Rentals", other: "Other" } as const;

export function MachineDetail(p: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [edit, setEdit] = useState(false);
  const [sell, setSell] = useState(false);
  const sold = p.machine.status === "sold";
  const kiosk = p.machine.kind === "rental_kiosk";
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        {sold && (
          <Card>
            <CardBody className="text-body">
              Sold on {formatDay(p.machine.soldOn)} for <strong>{formatMoney(p.machine.salePriceCents ?? 0)}</strong>
              {p.machine.purchaseCostCents != null && <> · margin {formatMoney((p.machine.salePriceCents ?? 0) - p.machine.purchaseCostCents)}</>}
              {p.machine.saleInvoiceId && (
                <>
                  {" · "}
                  <Link className="text-primary hover:underline" href={`/invoices/${p.machine.saleInvoiceId}`}>
                    Invoice
                  </Link>
                </>
              )}
            </CardBody>
          </Card>
        )}
        {!sold && !kiosk && p.perms.service && p.slots.length > 0 && <VisitForm machineId={p.machine.id} slots={p.slots} routeStopId={p.routeStopId} onDone={() => (p.routeStopId ? router.back() : router.refresh())} />}
        {!sold && !kiosk && p.perms.manage && <SlotsEditor machineId={p.machine.id} slots={p.slots} products={p.products} />}
        {!sold && !kiosk && !p.perms.manage && p.slots.length === 0 && (
          <Card>
            <EmptyState title="No slots set up" description="A manager needs to set up this machine's slots." />
          </Card>
        )}
        {!sold && p.perms.manage && <RevenueForm machineId={p.machine.id} kiosk={kiosk} today={p.today} />}
        <Card>
          <CardHeader title="Sales recorded" />
          {p.revenue.length === 0 ? (
            <EmptyState title="Nothing recorded yet" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Period</TH>
                  <TH>Type</TH>
                  <TH className="text-right">Gross</TH>
                  <TH className="hidden text-right sm:table-cell">Fees</TH>
                  <TH className="hidden text-right sm:table-cell">{kiosk ? "Rentals" : "Transactions"}</TH>
                </TR>
              </THead>
              <TBody>
                {p.revenue.map((r) => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap tabular">{r.period}</TD>
                    <TD>
                      {CHANNEL[r.channel as keyof typeof CHANNEL]}
                      {r.source === "csv" && <span className="ml-1 text-caption text-muted-foreground">imported</span>}
                    </TD>
                    <TD className="text-right tabular">{formatMoney(r.grossCents)}</TD>
                    <TD className="hidden text-right tabular sm:table-cell">{formatMoney(r.feesCents)}</TD>
                    <TD className="hidden text-right tabular sm:table-cell">
                      {r.transactions ?? "—"}
                      {r.unitsLost ? ` · ${r.unitsLost} lost` : ""}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
        {!kiosk && (
          <Card>
            <CardHeader title="Visits" />
            {p.visits.length === 0 ? (
              <EmptyState title="No visits yet" />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>When</TH>
                    <TH className="text-right">Sold</TH>
                    <TH className="text-right">Should have taken</TH>
                    <TH className="text-right">Cash collected</TH>
                  </TR>
                </THead>
                <TBody>
                  {p.visits.map((v) => (
                    <TR key={v.id}>
                      <TD className="whitespace-nowrap">{v.at}</TD>
                      <TD className="text-right tabular">{v.unitsSold}</TD>
                      <TD className="text-right tabular">{formatMoney(v.expectedCents)}</TD>
                      <TD className="text-right tabular">{v.cashCents ? formatMoney(v.cashCents) : "—"}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        )}
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Machine" />
          <CardBody className="space-y-2 text-body">
            {p.machine.serial && <p>Serial {p.machine.serial}</p>}
            {p.machine.paymentProvider && <p>Card reader: {p.machine.paymentProvider}</p>}
            {p.machine.readerId ? <p className="text-success">Live card sales on (reader {p.machine.readerId})</p> : <p className="text-muted-foreground">No reader linked. Add its ID to get card sales live.</p>}
            {kiosk && p.machine.rentalCapacity != null && <p>Holds {p.machine.rentalCapacity} rental units</p>}
            {p.machine.purchaseCostCents != null && <p>Cost {formatMoney(p.machine.purchaseCostCents)}{p.machine.purchasedOn ? ` on ${formatDay(p.machine.purchasedOn)}` : ""}</p>}
            {p.machine.notes && <p className="whitespace-pre-wrap text-muted-foreground">{p.machine.notes}</p>}
            {p.perms.manage && !sold && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="secondary" onClick={() => setEdit(true)}>
                  <Pencil /> Edit / move
                </Button>
                <Select
                  aria-label="Status"
                  className="h-8 w-40"
                  value={p.machine.status}
                  disabled={pending}
                  onChange={(e) =>
                    start(async () => {
                      const r = await setMachineStatusAction(p.machine.id, e.target.value as never);
                      r.ok ? toast.success(r.message) : toast.error(r.message);
                      router.refresh();
                    })
                  }
                >
                  <option value="deployed">Placed</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="in_storage">In storage</option>
                  <option value="retired">Retired</option>
                </Select>
                {p.perms.sell && (
                  <Button size="sm" variant="secondary" onClick={() => setSell(true)}>
                    Sell machine
                  </Button>
                )}
              </div>
            )}
          </CardBody>
        </Card>
        {!sold && (
          <Card>
            <CardHeader title="QR code" description="Stick it on the machine. Customers scan it to report a sold-out item, lost money or a problem." />
            <CardBody className="space-y-2">
              <div className="mx-auto size-44 rounded-lg border border-border bg-white p-2" role="img" aria-label={`QR code for ${p.machine.code}`} dangerouslySetInnerHTML={{ __html: p.qr.svg }} />
              <p className="text-center text-small font-semibold">{p.machine.code}</p>
              <div className="flex flex-wrap justify-center gap-2">
                <a href={p.qr.png} download={`${p.machine.code}-qr.png`} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-small hover:bg-surface-2">
                  <Download className="size-3.5" /> PNG
                </a>
                <a href={`/print/machine/${p.machine.id}`} target="_blank" className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-small hover:bg-surface-2">
                  <Printer className="size-3.5" /> Print sticker
                </a>
                <a href={p.qr.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-small hover:bg-surface-2">
                  Open page
                </a>
              </div>
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader title="Problem reports" />
          {p.reports.length === 0 ? (
            <CardBody className="text-small text-muted-foreground">None yet.</CardBody>
          ) : (
            <ul className="divide-y divide-border text-small">
              {p.reports.map((r) => (
                <li key={r.id} className="px-5 py-2.5">
                  <Badge tone={r.status === "open" ? (r.refund ? "danger" : "warning") : undefined}>{codeWords(r.status)}</Badge> <span className="font-medium">{r.kind.replace(/_/g, " ")}</span>
                  {r.slotCode && ` · ${r.slotCode}`}
                  <span className="block text-muted-foreground">{r.message}</span>
                  <span className="block text-caption text-subtle-foreground">
                    {r.at}
                    {r.resolution ? ` · ${r.resolution}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Dialog open={edit} onOpenChange={setEdit}>
        <DialogContent title={`Edit ${p.machine.code}`} className="max-w-2xl">
          <MachineForm sites={p.sites} initial={p.machine} onDone={() => (setEdit(false), router.refresh())} />
        </DialogContent>
      </Dialog>
      <Dialog open={sell} onOpenChange={setSell}>
        <DialogContent title={`Sell ${p.machine.code}`} description="Creates a draft invoice for the buyer and removes the machine from your fleet.">
          <ActionForm action={sellMachineAction} successToast>
            <DialogBody>
              <FormError />
              <input type="hidden" name="machineId" value={p.machine.id} />
              <SelectField name="customerId" label="Buyer" required>
                <option value="">Choose…</option>
                {p.buyers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField name="price" label="Sale price ($)" inputMode="decimal" required />
                <TextField name="soldOn" label="Sold on" type="date" defaultValue={p.today} required />
              </div>
              <label className="flex items-center gap-2 text-body">
                <Checkbox name="chargeTax" defaultChecked /> Add 15% tax
              </label>
              <TextField name="note" label="Note on invoice" />
              {p.machine.purchaseCostCents != null && <p className="text-small text-muted-foreground">You paid {formatMoney(p.machine.purchaseCostCents)} for it.</p>}
            </DialogBody>
            <DialogFooter>
              <SubmitButton>Sell and create invoice</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function VisitForm({ machineId, slots, routeStopId, onDone }: { machineId: string; slots: Slot[]; routeStopId: string | null; onDone: () => void }) {
  const [pending, start] = useTransition();
  const init = () => Object.fromEntries(slots.map((s) => [s.id, { counted: String(s.level), removed: "0", added: "0" }]));
  const [v, setV] = useState<Record<string, { counted: string; removed: string; added: string }>>(init);
  const [cash, setCash] = useState("");
  const [notes, setNotes] = useState("");
  const n = (x: string) => Math.max(0, Math.floor(Number(x) || 0));
  const totals = useMemo(() => {
    let units = 0;
    let money = 0;
    for (const s of slots) {
      const sold = Math.max(0, s.level - n(v[s.id].counted));
      units += sold;
      money += sold * s.effectivePriceCents;
    }
    return { units, money };
  }, [v, slots]);
  const set = (id: string, k: "counted" | "removed" | "added", val: string) => setV((x) => ({ ...x, [id]: { ...x[id], [k]: val } }));
  return (
    <Card>
      <CardHeader
        title="Record a visit"
        description="Count what's in each slot before filling. Sales since the last visit are worked out from the counts."
        actions={
          <Button size="sm" variant="secondary" onClick={() => setV((x) => Object.fromEntries(slots.map((s) => [s.id, { ...x[s.id], added: String(Math.max(0, s.capacity - (n(x[s.id].counted) - n(x[s.id].removed)))) }])))}>
            Fill all to full
          </Button>
        }
      />
      <Table>
        <THead>
          <TR>
            <TH>Slot</TH>
            <TH className="text-right">Left last time</TH>
            <TH>Counted now</TH>
            <TH>Removed (expired)</TH>
            <TH>Added</TH>
            <TH className="text-right">Sold</TH>
          </TR>
        </THead>
        <TBody>
          {slots.map((s) => (
            <TR key={s.id}>
              <TD className="whitespace-nowrap">
                <span className="font-medium">{s.code}</span> <span className="text-muted-foreground">{s.productName ?? "empty"}</span>
              </TD>
              <TD className="text-right tabular">{s.level}</TD>
              {(["counted", "removed", "added"] as const).map((k) => (
                <TD key={k}>
                  <Input aria-label={`${s.code} ${k}`} type="number" min={0} max={s.capacity} value={v[s.id][k]} onChange={(e) => set(s.id, k, e.target.value)} className="h-8 w-20" />
                </TD>
              ))}
              <TD className="text-right tabular">{Math.max(0, s.level - n(v[s.id].counted))}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <CardBody className="space-y-3 border-t border-border">
        <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
          <label className="text-body">
            <span className="mb-1 block font-medium">Cash collected ($)</span>
            <Input aria-label="Cash collected" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0.00" />
          </label>
          <label className="text-body">
            <span className="mb-1 block font-medium">Notes</span>
            <Textarea aria-label="Visit notes" rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-body text-muted-foreground">
            {totals.units} sold · should have taken in {formatMoney(totals.money)} (cash + card)
          </p>
          <Button
            loading={pending}
            onClick={() =>
              start(async () => {
                const r = await recordVisitAction({ machineId, routeStopId, cashCollected: cash, notes, lines: slots.map((s) => ({ slotId: s.id, counted: n(v[s.id].counted), removed: n(v[s.id].removed), added: n(v[s.id].added) })) });
                if (r.ok) {
                  toast.success(r.message);
                  setCash("");
                  setNotes("");
                  onDone();
                } else toast.error(r.message);
              })
            }
          >
            <Save /> Save visit
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

function SlotsEditor({ machineId, slots, products }: { machineId: string; slots: Slot[]; products: { id: string; name: string; priceCents: number }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(slots.length === 0);
  const [rows, setRows] = useState(() => slots.map((s) => ({ code: s.code, productId: s.productId ?? "", capacity: String(s.capacity), price: s.price })));
  const nextCode = () => {
    const last = rows.at(-1)?.code ?? "";
    const m = last.match(/^([A-Z]+)(\d+)$/i);
    return m ? `${m[1].toUpperCase()}${Number(m[2]) + 1}` : "A1";
  };
  return (
    <Card>
      <CardHeader
        title={`Slots · ${slots.length}`}
        description="What goes where, how many fit, and the price (blank uses the product's price)."
        actions={
          <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
            {open ? "Close" : "Edit slots"}
          </Button>
        }
      />
      {open && (
        <CardBody className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input aria-label="Slot code" value={r.code} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} className="h-8 w-16" />
              <Select aria-label={`Product in ${r.code}`} value={r.productId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, productId: e.target.value } : x)))} className="h-8 min-w-40 flex-1">
                <option value="">Empty</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatMoney(p.priceCents)}
                  </option>
                ))}
              </Select>
              <Input aria-label={`Capacity of ${r.code}`} type="number" min={1} value={r.capacity} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, capacity: e.target.value } : x)))} className="h-8 w-20" />
              <Input aria-label={`Price of ${r.code}`} placeholder="price" inputMode="decimal" value={r.price} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} className="h-8 w-24" />
              <Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.code}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          {products.length === 0 && <p className="text-small text-muted-foreground">Add products first under Products & stock.</p>}
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setRows([...rows, { code: nextCode(), productId: rows.at(-1)?.productId ?? "", capacity: rows.at(-1)?.capacity ?? "10", price: "" }])}>
              <Plus /> Add slot
            </Button>
            <Button
              size="sm"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await saveSlotsAction(machineId, rows.map((x) => ({ code: x.code, productId: x.productId || null, capacity: Number(x.capacity) || 1, price: x.price })));
                  if (r.ok) {
                    toast.success(r.message);
                    setOpen(false);
                    router.refresh();
                  } else toast.error(r.message);
                })
              }
            >
              Save slots
            </Button>
          </div>
        </CardBody>
      )}
    </Card>
  );
}

function RevenueForm({ machineId, kiosk, today }: { machineId: string; kiosk: boolean; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [csv, setCsv] = useState("");
  const [showCsv, setShowCsv] = useState(false);
  return (
    <Card>
      <CardHeader title={kiosk ? "Record rental income" : "Record card / cashless sales"} description={kiosk ? "From your kiosk platform's report: rentals, gross and fees for a period." : "From your card reader's dashboard (Nayax, Cantaloupe…). Cash is recorded with visits."} />
      <CardBody>
        <ActionForm action={addRevenueAction} resetOnSuccess onSuccess={() => router.refresh()}>
          <FormError />
          <input type="hidden" name="machineId" value={machineId} />
          <input type="hidden" name="channel" value={kiosk ? "rental" : "card"} />
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField name="periodStart" label="From" type="date" required />
            <TextField name="periodEnd" label="To" type="date" defaultValue={today} required />
            <TextField name="gross" label="Gross ($)" inputMode="decimal" required />
            <TextField name="fees" label="Fees ($)" inputMode="decimal" />
            <TextField name="transactions" label={kiosk ? "Rentals" : "Transactions"} type="number" min={0} />
            {kiosk && <TextField name="unitsLost" label="Units not returned" type="number" min={0} />}
          </div>
          <div className="mt-3 flex flex-wrap justify-between gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowCsv((x) => !x)}>
              <Upload /> Import a CSV for all machines
            </Button>
            <SubmitButton>Record</SubmitButton>
          </div>
        </ActionForm>
        {showCsv && (
          <div className="mt-3 space-y-2 border-t border-border pt-3">
            <p className="text-small text-muted-foreground">Columns: machine code, from (YYYY-MM-DD), to, gross, fees, {kiosk ? "rentals, units lost" : "transactions"}. One row per machine and period.</p>
            <Textarea aria-label="CSV" rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"VM-0001,2026-11-01,2026-11-30,230.00,11.50,92"} className="font-mono text-caption" />
            <Button
              size="sm"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await importRevenueAction(kiosk ? "rental" : "card", csv);
                  const bad = res.filter((r) => !r.ok);
                  toast[bad.length ? "error" : "success"](`${res.length - bad.length} imported${bad.length ? `, ${bad.length} failed: ${bad.map((b) => `row ${b.row} ${b.message}`).join("; ")}` : ""}`);
                  if (!bad.length) setCsv("");
                  router.refresh();
                })
              }
            >
              Import
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

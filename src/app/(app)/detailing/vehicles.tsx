"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Car, FileText, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatMoney } from "@/lib/money";
import {
  EXTRAS,
  EXTRA_LABEL,
  SIZE_LABEL,
  VEHICLE_SIZES,
  guessSize,
  priceVehicle,
  vehicleName,
  type DetailingPrices,
  type Extra,
  type VehicleSize,
} from "@/lib/detailing";
import { searchCustomersAction } from "@/app/(app)/crm-actions";
import {
  deleteVehicleAction,
  quoteVehicleAction,
  saveVehicleAction,
} from "./actions";

type Row = {
  id: string;
  customerId: string;
  customerName: string;
  year: number | null;
  make: string | null;
  model: string | null;
  color: string | null;
  plate: string | null;
  size: string;
  notes: string | null;
};
type Svc = { id: string; name: string; basePriceCents: number };

const sizeOf = (s: string): VehicleSize =>
  (VEHICLE_SIZES as readonly string[]).includes(s) ? (s as VehicleSize) : "car";
const selectCls =
  "mt-1 block w-full rounded-md border border-border bg-surface px-2 py-1.5 text-[13.5px]";

export function Vehicles({
  rows,
  prices,
  services,
  startCustomer,
  canEdit,
  canQuote,
}: {
  rows: Row[];
  prices: DetailingPrices;
  services: Svc[];
  startCustomer: { id: string; name: string } | null;
  canEdit: boolean;
  canQuote: boolean;
}) {
  const [adding, setAdding] = useState(!!startCustomer && canEdit);
  const [quoting, setQuoting] = useState<Row | null>(null);
  const [filter, setFilter] = useState("");
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f
      ? rows.filter((r) =>
          `${r.customerName} ${vehicleName(r)} ${r.plate ?? ""}`
            .toLowerCase()
            .includes(f),
        )
      : rows;
  }, [rows, filter]);

  return (
    <div className="space-y-4">
      {adding && (
        <AddVehicle start={startCustomer} onClose={() => setAdding(false)} />
      )}
      {quoting && (
        <QuoteVehicle
          vehicle={quoting}
          prices={prices}
          services={services}
          onClose={() => setQuoting(null)}
        />
      )}
      <Card>
        <CardHeader
          title="Vehicles"
          actions={
            <div className="flex gap-2">
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search"
                aria-label="Search vehicles"
                className="h-8 w-44"
              />
              {canEdit && !adding && (
                <Button type="button" size="sm" onClick={() => setAdding(true)}>
                  <Plus /> Add vehicle
                </Button>
              )}
            </div>
          }
        />
        {shown.length === 0 ? (
          <EmptyState
            title="No vehicles yet"
            description="Add a customer's vehicle and its size is picked from the make and model."
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Vehicle</TH>
                <TH>Owner</TH>
                <TH className="hidden md:table-cell">Size</TH>
                <TH className="hidden sm:table-cell">Plate</TH>
                <TH className="text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {shown.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium">
                    <span className="inline-flex items-center gap-2">
                      <Car
                        className="size-4 text-muted-foreground"
                        aria-hidden
                      />{" "}
                      {vehicleName(r)}
                    </span>
                    {r.notes && (
                      <div className="text-[12.5px] font-normal text-muted-foreground">
                        {r.notes}
                      </div>
                    )}
                  </TD>
                  <TD>
                    <Link
                      href={`/customers/${r.customerId}`}
                      className="hover:underline"
                    >
                      {r.customerName}
                    </Link>
                  </TD>
                  <TD className="hidden md:table-cell">
                    {SIZE_LABEL[sizeOf(r.size)]}
                  </TD>
                  <TD className="hidden sm:table-cell">{r.plate ?? "—"}</TD>
                  <TD className="whitespace-nowrap text-right">
                    {canQuote && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setQuoting(r)}
                        aria-label={`Quote ${vehicleName(r)}`}
                      >
                        <FileText /> Quote
                      </Button>
                    )}
                    {canEdit && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove ${vehicleName(r)}`}
                        onClick={async () => {
                          if (!confirm(`Remove ${vehicleName(r)}?`)) return;
                          const res = await deleteVehicleAction(r.id);
                          if (res.ok) toast.success("Vehicle removed");
                          else toast.error(res.message);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function AddVehicle({
  start,
  onClose,
}: {
  start: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const [customer, setCustomer] = useState(start);
  const [cq, setCq] = useState("");
  const [cands, setCands] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (cq.trim().length < 2) return;
    const t = setTimeout(
      async () =>
        setCands(
          (
            (await searchCustomersAction(cq).catch(() => [])) as {
              id: string;
              name: string;
            }[]
          ).slice(0, 6),
        ),
      250,
    );
    return () => clearTimeout(t);
  }, [cq]);
  const [v, setV] = useState({
    year: "",
    make: "",
    model: "",
    color: "",
    plate: "",
    notes: "",
  });
  const [size, setSize] = useState<VehicleSize | "">("");
  const guessed = guessSize(v.make, v.model);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV({ ...v, [k]: e.target.value });

  const save = async () => {
    if (!customer) return toast.error("Pick the customer");
    setSaving(true);
    const r = await saveVehicleAction({
      customerId: customer.id,
      year: v.year ? Number(v.year) : null,
      make: v.make,
      model: v.model,
      color: v.color,
      plate: v.plate,
      notes: v.notes,
      size: size || guessed,
    });
    setSaving(false);
    if (!r.ok) return toast.error(r.message);
    toast.success("Vehicle added");
    onClose();
  };

  return (
    <Card>
      <CardHeader title="Add a vehicle" />
      <CardBody className="grid gap-3 text-[13.5px] sm:grid-cols-2">
        <div className="sm:col-span-2">
          {customer ? (
            <p>
              Owner: <b>{customer.name}</b>{" "}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => setCustomer(null)}
              >
                Change
              </button>
            </p>
          ) : (
            <div className="relative">
              <Input
                value={cq}
                onChange={(e) => setCq(e.target.value)}
                placeholder="Customer (search by name or phone)"
                aria-label="Customer"
              />
              {cands.length > 0 && (
                <ul className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border border-border bg-surface shadow-lg">
                  {cands.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left hover:bg-surface-2"
                        onClick={() => (
                          setCustomer({ id: c.id, name: c.name }),
                          setCands([]),
                          setCq("")
                        )}
                      >
                        {c.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <label>
          <span className="font-medium">Year</span>
          <Input
            value={v.year}
            onChange={set("year")}
            inputMode="numeric"
            className="mt-1"
            placeholder="2021"
          />
        </label>
        <label>
          <span className="font-medium">Make</span>
          <Input
            value={v.make}
            onChange={set("make")}
            className="mt-1"
            placeholder="Toyota"
          />
        </label>
        <label>
          <span className="font-medium">Model</span>
          <Input
            value={v.model}
            onChange={set("model")}
            className="mt-1"
            placeholder="RAV4"
          />
        </label>
        <label>
          <span className="font-medium">Colour</span>
          <Input value={v.color} onChange={set("color")} className="mt-1" />
        </label>
        <label>
          <span className="font-medium">Plate</span>
          <Input value={v.plate} onChange={set("plate")} className="mt-1" />
        </label>
        <label>
          <span className="font-medium">Size</span>
          <select
            value={size}
            onChange={(e) => setSize(e.target.value as VehicleSize | "")}
            className={selectCls}
            aria-label="Size"
          >
            <option value="">Auto: {SIZE_LABEL[guessed]}</option>
            {VEHICLE_SIZES.map((s) => (
              <option key={s} value={s}>
                {SIZE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className="font-medium">Notes</span>
          <Input
            value={v.notes}
            onChange={set("notes")}
            className="mt-1"
            placeholder="Car seat in the back, scratch on the rear bumper"
          />
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save vehicle"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

function QuoteVehicle({
  vehicle,
  prices,
  services,
  onClose,
}: {
  vehicle: Row;
  prices: DetailingPrices;
  services: Svc[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(
    services[0] ? [services[0].id] : [],
  );
  const [extras, setExtras] = useState<Extra[]>([]);
  const [busy, setBusy] = useState(false);
  const size = sizeOf(vehicle.size);
  const q = priceVehicle(
    prices,
    services.filter((s) => picked.includes(s.id)),
    size,
    extras,
  );
  const toggle = <T,>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  return (
    <Card>
      <CardHeader
        title={`Quote: ${vehicleName(vehicle)}`}
        description={`${vehicle.customerName} · ${SIZE_LABEL[size]}`}
      />
      <CardBody className="grid gap-4 text-[13.5px] md:grid-cols-2">
        <div className="space-y-3">
          <fieldset className="space-y-1.5">
            <legend className="mb-1 font-medium">Services</legend>
            {services.map((s) => (
              <label key={s.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={picked.includes(s.id)}
                  onChange={() => setPicked(toggle(picked, s.id))}
                />{" "}
                {s.name}
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-1.5">
            <legend className="mb-1 font-medium">Condition</legend>
            {EXTRAS.filter((e) => prices.extras[e] > 0).map((e) => (
              <label key={e} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={extras.includes(e)}
                  onChange={() => setExtras(toggle(extras, e))}
                />{" "}
                {EXTRA_LABEL[e]}
              </label>
            ))}
          </fieldset>
        </div>
        <div className="space-y-1.5">
          {q.lines.map((l) => (
            <div key={l.name} className="flex justify-between gap-3">
              <span>{l.name}</span>
              <span className="tabular-nums">{formatMoney(l.unitCents)}</span>
            </div>
          ))}
          <div className="flex justify-between gap-3 border-t border-border pt-2 font-semibold">
            <span>Total before tax</span>
            <span className="tabular-nums" data-testid="vehicle-total">
              {formatMoney(q.totalCents)}
            </span>
          </div>
          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              disabled={busy || !picked.length}
              onClick={async () => {
                setBusy(true);
                const r = await quoteVehicleAction({
                  vehicleId: vehicle.id,
                  serviceIds: picked,
                  extras,
                });
                setBusy(false);
                if (!r.ok) return toast.error(r.message);
                router.push(`/estimates/${r.estimateId}`);
              }}
            >
              <FileText /> Make a quote
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

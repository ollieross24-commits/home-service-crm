"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { LayerGroup, Map as LMap } from "leaflet";
import { toast } from "sonner";
import { CalendarPlus, Check, PenLine, Trash2, Undo2, Upload } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { WEEKDAYS, type LatLng, type PickupException, type ZoneShape } from "@/lib/bins";
import { localInputToIso } from "@/lib/tz-input";
import { deleteZoneAction, importZonesAction, saveBinSettingsAction, saveZoneAction } from "../actions";
import { escapeHtml } from "@/lib/html";

type Zone = {
  id: string;
  name: string;
  weekday: number | null;
  everyOtherWeek: boolean;
  anchorDate: string | null;
  shape: ZoneShape | null;
  streets: string[] | null;
  dates: string[];
  exceptions: PickupException[];
  color: string;
  source: string;
};
type Stop = { customerId: string; name: string; address: string; lat: number | null; lng: number | null; zoneId: string; pickup: string; clean: string; bookedOn: string | null };
export type BinScheduleData = {
  today: string;
  offset: number;
  zones: Zone[];
  stops: Stop[];
  outside: number;
  calendar: { id: string; name: string; color: string; pickups: string[] }[];
};

const dayLabel = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

function ruleText(z: Zone) {
  if (z.weekday == null) return z.dates.length ? `${z.dates.length} dates from a calendar` : "No pickup day set";
  return `${z.everyOtherWeek ? "Every other" : "Every"} ${WEEKDAYS[z.weekday]}`;
}

export function BinSchedule({ data, home, canEdit, canBook, timezone }: { data: BinScheduleData; home: { lat: number; lng: number }; canEdit: boolean; canBook: boolean; timezone: string }) {
  const zoneById = useMemo(() => new Map(data.zones.map((z) => [z.id, z])), [data.zones]);
  const [editing, setEditing] = useState<Partial<Zone> | null>(null);
  const [drawing, setDrawing] = useState<LatLng[] | null>(null);

  // ---------- map ----------
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const L = useRef<typeof import("leaflet") | null>(null);
  const drawingRef = useRef(drawing);
  useEffect(() => {
    drawingRef.current = drawing;
  }, [drawing]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const leaflet = (await import("leaflet")).default;
      if (cancelled || !mapEl.current || map.current) return;
      L.current = leaflet;
      const m = leaflet.map(mapEl.current, { doubleClickZoom: false }).setView([home.lat, home.lng], 12);
      leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(m);
      layer.current = leaflet.layerGroup().addTo(m);
      m.on("click", (e) => {
        if (drawingRef.current) setDrawing([...drawingRef.current, [e.latlng.lat, e.latlng.lng]]);
      });
      map.current = m;
      setReady(true);
      setTimeout(() => m.invalidateSize(), 100);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, [home.lat, home.lng]);

  useEffect(() => {
    const leaflet = L.current;
    const g = layer.current;
    if (!leaflet || !g || !ready) return;
    g.clearLayers();
    const bounds: LatLng[] = [];
    for (const z of data.zones) {
      for (const ring of z.shape ?? []) {
        leaflet.polygon(ring, { color: z.color, weight: 2, fillOpacity: 0.15 }).bindTooltip(escapeHtml(`${z.name}: ${ruleText(z)}`)).addTo(g);
        bounds.push(...ring);
      }
    }
    for (const s of data.stops) {
      if (s.lat == null || s.lng == null) continue;
      const z = zoneById.get(s.zoneId);
      leaflet.circleMarker([s.lat, s.lng], { radius: 6, color: "#fff", weight: 1.5, fillColor: z?.color ?? "#16a34a", fillOpacity: 1 }).bindTooltip(escapeHtml(`${s.name}: clean ${dayLabel(s.clean)}`)).addTo(g);
      bounds.push([s.lat, s.lng]);
    }
    if (drawing) {
      if (drawing.length >= 2) leaflet.polygon(drawing, { color: "#111827", weight: 2, dashArray: "6 6", fillOpacity: 0.08 }).addTo(g);
      for (const p of drawing) leaflet.circleMarker(p, { radius: 4, color: "#fff", weight: 1.5, fillColor: "#111827", fillOpacity: 1 }).addTo(g);
    } else if (bounds.length && !editing) {
      map.current?.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
    }
  }, [data, drawing, ready, zoneById, editing]);

  // ---------- import ----------
  const fileRef = useRef<HTMLInputElement>(null);
  const [replace, setReplace] = useState(false);
  const [importing, setImporting] = useState(false);
  const importFile = async (f: File) => {
    if (f.size > 15_000_000) return toast.error("That file is over 15 MB. Trim it to your service area first.");
    setImporting(true);
    const r = await importZonesAction({ fileName: f.name, text: await f.text(), replace });
    setImporting(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!r.ok) return toast.error(r.message);
    toast.success(`Added ${r.added} pickup area${r.added === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} skipped)` : ""}`);
    if (r.note) toast.message(r.note);
  };

  const offset = data.offset;
  const byClean = useMemo(() => {
    const m = new Map<string, Stop[]>();
    for (const s of data.stops) m.set(s.clean, [...(m.get(s.clean) ?? []), s]);
    return [...m.entries()];
  }, [data.stops]);

  const bookHref = (s: Stop) => `/jobs/new?customer=${s.customerId}&start=${encodeURIComponent(localInputToIso(`${s.clean}T09:00`, timezone) ?? "")}`;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-3">
          {drawing && (
            <Alert tone="info">
              Tap the map around the area, corner by corner. {drawing.length < 3 ? `${3 - drawing.length} more point${drawing.length === 2 ? "" : "s"} needed.` : "Press Done when the outline is closed."}
            </Alert>
          )}
          <div className="relative h-[min(60vh,520px)] overflow-hidden rounded-lg border border-border">
            <div ref={mapEl} className="absolute inset-0 z-0" role="application" aria-label="Pickup areas map" />
            {drawing && (
              <div className="absolute inset-x-3 bottom-3 z-[500] flex justify-center gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setDrawing(drawing.length ? drawing.slice(0, -1) : null)}>
                  <Undo2 /> Undo
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={() => setDrawing(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={drawing.length < 3}
                  onClick={() => {
                    setEditing((e) => ({ ...(e ?? { name: "", weekday: 1, everyOtherWeek: false, exceptions: [], dates: [], color: "#16a34a" }), shape: [drawing] }));
                    setDrawing(null);
                  }}
                >
                  <Check /> Done
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {canEdit && (
            <Card>
              <CardHeader title="Add pickup areas" />
              <CardBody className="space-y-3 text-[13.5px]">
                <p className="text-muted-foreground">
                  Import your city&apos;s schedule: a <b>GeoJSON</b> map of collection zones (from its open-data site), a <b>spreadsheet</b> with Street and Day columns, or a <b>calendar file (.ics)</b> of pickup dates. Or draw an area yourself.
                </p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace the areas I have
                </label>
                <input ref={fileRef} type="file" accept=".geojson,.json,.csv,.ics,.txt" className="sr-only" aria-label="Schedule file" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => fileRef.current?.click()} disabled={importing}>
                    <Upload /> {importing ? "Importing…" : "Import a file"}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => (setEditing(null), setDrawing([]))} disabled={!!drawing}>
                    <PenLine /> Draw an area
                  </Button>
                </div>
              </CardBody>
            </Card>
          )}

          {editing && <ZoneForm key={editing.id ?? "new"} zone={editing} onClose={() => setEditing(null)} onRedraw={() => setDrawing([])} />}

          <Card>
            <CardHeader title="Pickup areas" />
            <CardBody className="space-y-2 text-[13.5px]">
              {data.zones.length === 0 ? (
                <p className="text-muted-foreground">No areas yet.</p>
              ) : (
                data.zones.map((z) => (
                  <div key={z.id} className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="size-3 shrink-0 rounded-full" style={{ background: z.color }} aria-hidden />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{z.name}</div>
                        <div className="text-[12.5px] text-muted-foreground">
                          {ruleText(z)}
                          {z.streets?.length ? ` · ${z.streets.length} streets` : ""}
                          {z.exceptions.length ? ` · ${z.exceptions.length} holiday change${z.exceptions.length === 1 ? "" : "s"}` : ""}
                        </div>
                      </div>
                    </div>
                    {canEdit && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(z)}>
                        Edit
                      </Button>
                    )}
                  </div>
                ))
              )}
              {canEdit && (
                <div className="flex items-center gap-2 border-t border-border pt-3">
                  <label htmlFor="clean-offset" className="text-[13px]">
                    Clean bins
                  </label>
                  <select
                    id="clean-offset"
                    defaultValue={offset}
                    className="rounded-md border border-border bg-surface px-2 py-1 text-[13px]"
                    onChange={async (e) => {
                      const r = await saveBinSettingsAction(Number(e.target.value));
                      if (r.ok) toast.success("Saved");
                      else toast.error(r.message);
                    }}
                  >
                    <option value={0}>on pickup day, after the truck</option>
                    <option value={1}>the day after pickup</option>
                    <option value={2}>two days after pickup</option>
                  </select>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      {data.calendar.length > 0 && (
        <Card>
          <CardHeader title="Next two weeks of pickups" />
          <CardBody className="overflow-x-auto">
            <div className="flex min-w-max gap-2">
              {Array.from({ length: 14 }, (_, i) => {
                const d = new Date(`${data.today}T12:00:00Z`);
                d.setUTCDate(d.getUTCDate() + i);
                const iso = d.toISOString().slice(0, 10);
                const zs = data.calendar.filter((c) => c.pickups.includes(iso));
                const cleans = data.stops.filter((s) => s.clean === iso).length;
                return (
                  <div key={iso} className={cn("w-28 rounded-md border border-border p-2 text-[12.5px]", iso === data.today && "border-primary")}>
                    <div className="font-medium">{dayLabel(iso)}</div>
                    {zs.map((z) => (
                      <div key={z.id} className="mt-1 flex items-center gap-1 truncate">
                        <span className="size-2 shrink-0 rounded-full" style={{ background: z.color }} aria-hidden />
                        <span className="truncate">{z.name}</span>
                      </div>
                    ))}
                    {cleans > 0 && <div className="mt-1 font-medium text-primary">{cleans} to clean</div>}
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="Bins to clean" />
        {data.stops.length === 0 ? (
          <EmptyState
            title={data.zones.length ? "No customers inside your pickup areas yet" : "Add your pickup areas first"}
            description={data.zones.length ? "Customers are placed in an area by their address. Check their addresses are on the map." : "Import the city's schedule or draw an area, and customers' clean dates follow their garbage day."}
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Clean on</TH>
                <TH>Customer</TH>
                <TH className="hidden md:table-cell">Area</TH>
                <TH className="hidden sm:table-cell">Pickup</TH>
                <TH className="text-right">Job</TH>
              </TR>
            </THead>
            <TBody>
              {byClean.flatMap(([day, stops]) =>
                stops.map((s, i) => {
                  const z = zoneById.get(s.zoneId);
                  const booked = s.bookedOn && s.bookedOn <= s.clean;
                  return (
                    <TR key={s.customerId}>
                      <TD className="whitespace-nowrap font-medium">{i === 0 ? dayLabel(day) : ""}</TD>
                      <TD>
                        <Link href={`/customers/${s.customerId}`} className="font-medium hover:underline">
                          {s.name}
                        </Link>
                        <div className="text-[12.5px] text-muted-foreground">{s.address}</div>
                      </TD>
                      <TD className="hidden md:table-cell">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2 rounded-full" style={{ background: z?.color }} aria-hidden />
                          {z?.name}
                        </span>
                      </TD>
                      <TD className="hidden whitespace-nowrap sm:table-cell">{dayLabel(s.pickup)}</TD>
                      <TD className="text-right">
                        {booked ? (
                          <Badge tone="success">Booked {dayLabel(s.bookedOn!)}</Badge>
                        ) : canBook ? (
                          <Link href={bookHref(s)} className={buttonVariants({ size: "sm", variant: "secondary" })} aria-label={`Book ${s.name}`}>
                            <CalendarPlus /> Book
                          </Link>
                        ) : null}
                      </TD>
                    </TR>
                  );
                }),
              )}
            </TBody>
          </Table>
        )}
        {data.outside > 0 && data.zones.length > 0 && <p className="px-4 py-3 text-[12.5px] text-muted-foreground">{data.outside} customer{data.outside === 1 ? " is" : "s are"} outside every pickup area.</p>}
      </Card>
    </div>
  );
}

function ZoneForm({ zone, onClose, onRedraw }: { zone: Partial<Zone>; onClose: () => void; onRedraw: () => void }) {
  const [name, setName] = useState(zone.name ?? "");
  const [weekday, setWeekday] = useState<number | null>(zone.weekday ?? (zone.dates?.length ? null : 1));
  const [eow, setEow] = useState(zone.everyOtherWeek ?? false);
  const [anchor, setAnchor] = useState(zone.anchorDate ?? "");
  const [streets, setStreets] = useState((zone.streets ?? []).join("\n"));
  const [exceptions, setExceptions] = useState<PickupException[]>(zone.exceptions ?? []);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const r = await saveZoneAction({
      id: zone.id,
      name,
      weekday,
      everyOtherWeek: eow,
      anchorDate: eow ? anchor || null : null,
      shape: zone.shape ?? null,
      streets: streets.split("\n").map((s) => s.trim()).filter(Boolean),
      dates: zone.dates ?? [],
      exceptions: exceptions.filter((e) => e.date),
      color: zone.color ?? "#16a34a",
    });
    setSaving(false);
    if (!r.ok) return toast.error(r.message);
    toast.success("Pickup area saved");
    onClose();
  };

  return (
    <Card>
      <CardHeader title={zone.id ? "Edit pickup area" : "New pickup area"} />
      <CardBody className="space-y-3 text-[13.5px]">
        <label className="block">
          <span className="font-medium">Name</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1" placeholder="e.g. North end" />
        </label>
        <label className="block">
          <span className="font-medium">Garbage day</span>
          <select value={weekday ?? ""} onChange={(e) => setWeekday(e.target.value === "" ? null : Number(e.target.value))} className="mt-1 block w-full rounded-md border border-border bg-surface px-2 py-1.5">
            {zone.dates?.length ? <option value="">Dates from the calendar file ({zone.dates.length})</option> : null}
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </label>
        {weekday != null && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={eow} onChange={(e) => setEow(e.target.checked)} /> Every other week
          </label>
        )}
        {eow && weekday != null && (
          <label className="block">
            <span className="font-medium">A date the truck came</span>
            <Input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} className="mt-1" />
          </label>
        )}
        <div>
          <div className="flex items-center justify-between">
            <span className="font-medium">Holiday changes</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setExceptions([...exceptions, { date: "", movedTo: null }])}>
              Add
            </Button>
          </div>
          {exceptions.map((e, i) => (
            <div key={i} className="mt-1 flex items-center gap-1.5">
              <Input type="date" aria-label="Usual pickup" value={e.date} onChange={(ev) => setExceptions(exceptions.map((x, j) => (j === i ? { ...x, date: ev.target.value } : x)))} />
              <span className="text-muted-foreground">to</span>
              <Input type="date" aria-label="Moved to (blank = cancelled)" value={e.movedTo ?? ""} onChange={(ev) => setExceptions(exceptions.map((x, j) => (j === i ? { ...x, movedTo: ev.target.value || null } : x)))} />
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove holiday change" onClick={() => setExceptions(exceptions.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          {exceptions.length > 0 && <p className="mt-1 text-[12px] text-muted-foreground">Leave &quot;to&quot; blank when the pickup is cancelled.</p>}
        </div>
        <label className="block">
          <span className="font-medium">Streets (one per line, optional)</span>
          <textarea value={streets} onChange={(e) => setStreets(e.target.value)} rows={3} className="mt-1 block w-full rounded-md border border-border bg-surface px-2 py-1.5" placeholder={"Queen St\nElm Ave"} />
        </label>
        <p className="text-[12.5px] text-muted-foreground">{zone.shape?.length ? `Outline: ${zone.shape.length} shape${zone.shape.length === 1 ? "" : "s"} on the map.` : "No outline: customers are matched by street name."}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save area"}
          </Button>
          <Button type="button" variant="secondary" onClick={onRedraw}>
            <PenLine /> {zone.shape?.length ? "Redraw outline" : "Draw outline"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {zone.id && (
            <Button
              type="button"
              variant="ghost"
              className="text-danger"
              onClick={async () => {
                if (!confirm(`Delete ${zone.name}?`)) return;
                const r = await deleteZoneAction(zone.id!);
                if (!r.ok) return toast.error(r.message);
                toast.success("Pickup area deleted");
                onClose();
              }}
            >
              <Trash2 /> Delete
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

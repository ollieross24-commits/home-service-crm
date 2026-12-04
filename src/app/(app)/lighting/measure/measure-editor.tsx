"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { LayerGroup, Map as LMap } from "leaflet";
import { toast } from "sonner";
import { Check, FileText, Search, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/misc";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import {
  COUNT_RUNS,
  DEFAULT_PITCH,
  PITCHES,
  PRODUCT_LABEL,
  RUN_INPUT,
  RUN_LABEL,
  RUN_TYPES,
  priceRuns,
  runAmount,
  type LatLng,
  type LightProduct,
  type LightingPrices,
  type Run,
  type RunType,
} from "@/lib/lighting";
import { searchCustomersAction, searchPlacesAction } from "@/app/(app)/crm-actions";
import { estimateFromMeasurementAction, satelliteAction, saveMeasurementAction } from "../actions";

/** One colour per kind of run, so the drawing reads at a glance on the satellite photo. */
const RUN_COLOR: Record<RunType, string> = {
  eave: "#facc15",
  ridge: "#f97316",
  rake: "#ef4444",
  hip: "#ec4899",
  arch: "#a855f7",
  vertical: "#38bdf8",
  ground: "#22c55e",
  tree: "#16a34a",
  bush: "#84cc16",
  wreath: "#14b8a6",
};

/** Short button names; the full name shows in the list. */
const RUN_SHORT: Record<RunType, string> = {
  eave: "Eave",
  ridge: "Ridge",
  rake: "Peak",
  hip: "Hip / valley",
  arch: "Arch",
  vertical: "Corner / column",
  ground: "Walkway",
  tree: "Tree",
  bush: "Bush",
  wreath: "Wreath",
};

export type MeasureInitial = {
  id?: string;
  label: string;
  lat: number | null;
  lng: number | null;
  product: LightProduct;
  storeys: number;
  runs: Run[];
  customer: { id: string; name: string } | null;
  lead: { id: string; name: string } | null;
  addressId: string | null;
  estimateId: string | null;
  notes: string | null;
};

const newId = () => Math.random().toString(36).slice(2, 10);
const ft = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)} ft`;

export function MeasureEditor({ initial, prices, home, canQuote }: { initial: MeasureInitial; prices: LightingPrices; home: { lat: number; lng: number }; canQuote: boolean }) {
  const router = useRouter();
  const [id, setId] = useState(initial.id);
  const [label, setLabel] = useState(initial.label);
  const [centre, setCentre] = useState<LatLng | null>(initial.lat !== null && initial.lng !== null ? [initial.lat, initial.lng] : null);
  const [product, setProduct] = useState<LightProduct>(initial.product);
  const [storeys, setStoreys] = useState(initial.storeys);
  const [runs, setRuns] = useState<Run[]>(initial.runs);
  const [customer, setCustomer] = useState(initial.customer);
  const [lead] = useState(initial.lead);
  const [tool, setTool] = useState<RunType>("eave");
  const [drawing, setDrawing] = useState<Run | null>(null);
  const [imagery, setImagery] = useState<"esri" | "street" | null>(null);
  const [imageryNote, setImageryNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(!initial.id);

  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const L = useRef<typeof import("leaflet") | null>(null);
  // The map click handler is bound once; it reads the latest tool and run through these.
  const toolRef = useRef(tool);
  const drawingRef = useRef(drawing);
  useEffect(() => {
    toolRef.current = tool;
    drawingRef.current = drawing;
  }, [tool, drawing]);

  const change = (fn: (r: Run[]) => Run[]) => {
    setRuns(fn);
    setDirty(true);
  };

  /** Ends the run being traced: kept if it has enough points, dropped otherwise. */
  const finish = (d: Run | null = drawingRef.current) => {
    if (!d) return;
    if (d.points.length >= 2) change((r) => [...r, d]);
    setDrawing(null);
  };

  const onMapClick = (p: LatLng) => {
    const t = toolRef.current;
    const kind = RUN_INPUT[t];
    if (kind === "trace") {
      const d = drawingRef.current;
      setDrawing(d && d.type === t ? { ...d, points: [...d.points, p] } : { id: newId(), type: t, points: [p], pitch: t === "rake" || t === "hip" ? DEFAULT_PITCH : undefined });
      return;
    }
    if (kind === "arch") {
      const d = drawingRef.current;
      if (d && d.type === "arch") finish({ ...d, points: [...d.points, p] });
      else setDrawing({ id: newId(), type: "arch", points: [p], heightFt: 2 });
      return;
    }
    // Heights and counts are typed; the tap just marks where it is.
    change((r) => [...r, { id: newId(), type: t, points: [p], count: 1, heightFt: t === "vertical" ? 10 * storeys : t === "tree" ? 8 : undefined, wrap: t === "tree" ? "trunk" : undefined }]);
  };

  // Map setup, once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const leaflet = (await import("leaflet")).default;
      const src = await satelliteAction().catch(() => null);
      if (cancelled || !mapEl.current || map.current) return;
      L.current = leaflet;
      const start = centre ?? [home.lat, home.lng];
      const m = leaflet.map(mapEl.current, { zoomControl: true, doubleClickZoom: false, maxZoom: 21 }).setView(start, centre ? 20 : 13);
      const tiles = src ?? { mode: "street" as const, url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: "&copy; OpenStreetMap contributors", reason: "not_configured" as const };
      leaflet.tileLayer(tiles.url, { maxZoom: 21, maxNativeZoom: tiles.mode === "esri" ? 19 : 19, attribution: tiles.attribution }).addTo(m);
      setImagery(tiles.mode);
      if (tiles.mode === "street")
        setImageryNote(
          "reason" in tiles && tiles.reason === "monthly_limit"
            ? "Satellite view is paused until next month (free allowance used). Trace on the street map, or measure from a photo."
            : "Satellite view isn't set up yet, so this is the street map. Building outlines still show at close zoom.",
        );
      layer.current = leaflet.layerGroup().addTo(m);
      m.on("click", (e) => onMapClick([e.latlng.lat, e.latlng.lng]));
      m.on("dblclick", () => finish());
      map.current = m;
      setTimeout(() => m.invalidateSize(), 100);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw every run on each change.
  useEffect(() => {
    const leaflet = L.current;
    const g = layer.current;
    if (!leaflet || !g) return;
    g.clearLayers();
    for (const r of [...runs, ...(drawing ? [drawing] : [])]) {
      const color = RUN_COLOR[r.type];
      const pending = r === drawing;
      if (r.points.length >= 2) leaflet.polyline(r.points, { color, weight: 5, opacity: 0.95, dashArray: pending ? "6 6" : undefined }).addTo(g);
      for (const p of r.points) leaflet.circleMarker(p, { radius: r.points.length === 1 ? 7 : 4, color: "#fff", weight: 1.5, fillColor: color, fillOpacity: 1 }).addTo(g);
    }
  }, [runs, drawing, imagery]);

  const quote = useMemo(() => priceRuns(runs, product, prices, storeys), [runs, product, prices, storeys]);
  const priced = quote.lines.some((l) => l.unitCents > 0);

  // ---------- address search ----------
  const [q, setQ] = useState("");
  const [places, setPlaces] = useState<{ label: string; lat: number; lng: number }[]>([]);
  useEffect(() => {
    if (q.trim().length < 3) return;
    const t = setTimeout(async () => setPlaces((await searchPlacesAction(q, centre ? { lat: centre[0], lng: centre[1] } : null).catch(() => [])).slice(0, 5)), 300);
    return () => clearTimeout(t);
  }, [q, centre]);
  const goTo = (p: { label: string; lat: number; lng: number }) => {
    setCentre([p.lat, p.lng]);
    if (!label || label === "New measurement") setLabel(p.label);
    setDirty(true);
    setPlaces([]);
    setQ("");
    map.current?.setView([p.lat, p.lng], 20);
  };

  // ---------- customer search ----------
  const [cq, setCq] = useState("");
  const [cands, setCands] = useState<{ id: string; name: string; address: string | null }[]>([]);
  useEffect(() => {
    if (cq.trim().length < 2) return;
    const t = setTimeout(async () => setCands(((await searchCustomersAction(cq).catch(() => [])) as { id: string; name: string; address: string | null }[]).slice(0, 6)), 250);
    return () => clearTimeout(t);
  }, [cq]);

  const save = async () => {
    finish();
    setSaving(true);
    const pos = map.current?.getCenter();
    const r = await saveMeasurementAction({
      id,
      customerId: customer?.id ?? null,
      leadId: lead?.id ?? null,
      addressId: initial.addressId,
      label: label.trim() || "Unnamed house",
      lat: centre?.[0] ?? pos?.lat ?? null,
      lng: centre?.[1] ?? pos?.lng ?? null,
      product,
      storeys,
      runs: drawing && drawing.points.length >= 2 ? [...runs, drawing] : runs,
      imagery: imagery ?? "street",
      notes: initial.notes,
    });
    setSaving(false);
    if (!r.ok) return toast.error(r.message), null;
    toast.success("Measurement saved");
    setDirty(false);
    if (!id) {
      setId(r.id);
      router.replace(`/lighting/measure/${r.id}`);
    }
    return r.id;
  };

  const quoteIt = async () => {
    const saved = dirty || !id ? await save() : id;
    if (!saved) return;
    const r = await estimateFromMeasurementAction(saved);
    if (!r.ok) return toast.error(r.message);
    router.push(`/estimates/${r.estimateId}`);
  };

  const update = (rid: string, patch: Partial<Run>) => change((rs) => rs.map((r) => (r.id === rid ? { ...r, ...patch } : r)));
  const kind = RUN_INPUT[tool];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find the house: type an address" className="pl-9" aria-label="Find the house" />
          {places.length > 0 && (
            <ul className="absolute z-[600] mt-1 w-full overflow-hidden rounded-md border border-border bg-surface shadow-lg">
              {places.map((p) => (
                <li key={`${p.lat},${p.lng}`}>
                  <button type="button" className="w-full px-3 py-2 text-left text-[13.5px] hover:bg-surface-2" onClick={() => goTo(p)}>
                    {p.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {imageryNote && <Alert tone="info">{imageryNote}</Alert>}
        <div role="toolbar" aria-label="What are you drawing?" className="flex flex-wrap gap-1.5">
          {RUN_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tool === t}
              onClick={() => {
                finish();
                setTool(t);
              }}
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors", tool === t ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface hover:border-border-strong")}
            >
              <span className="size-2.5 rounded-full" style={{ background: RUN_COLOR[t] }} aria-hidden />
              {RUN_SHORT[t]}
            </button>
          ))}
        </div>
        <div className="relative h-[min(65vh,560px)] overflow-hidden rounded-lg border border-border">
          <div ref={mapEl} className="absolute inset-0 z-0" role="application" aria-label="Satellite map for tracing rooflines" data-imagery={imagery ?? ""} />
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[500] flex justify-center">
            <p className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-full bg-background/90 px-3 py-1.5 text-[12.5px] shadow">
              {kind === "trace" && (drawing ? `Tap the next corner of the ${RUN_SHORT[tool].toLowerCase()}. Double-tap or press Done to finish.` : `Tap where the ${RUN_SHORT[tool].toLowerCase()} starts.`)}
              {kind === "arch" && (drawing ? "Now tap the other end of the arch." : "Tap one end of the arch.")}
              {(kind === "height" || kind === "tree" || kind === "count") && `Tap each ${RUN_SHORT[tool].toLowerCase()}; set heights and counts in the list.`}
              {drawing && (
                <>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDrawing(drawing.points.length > 1 ? { ...drawing, points: drawing.points.slice(0, -1) } : null)}>
                    <Undo2 /> Undo
                  </Button>
                  <Button type="button" size="sm" onClick={() => finish()}>
                    <Check /> Done
                  </Button>
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <Card>
          <CardBody className="space-y-3">
            <label className="block text-[13px] font-medium">
              House
              <Input value={label} onChange={(e) => (setLabel(e.target.value), setDirty(true))} className="mt-1" placeholder="Address or name" />
            </label>
            {lead ? (
              <p className="text-[13.5px]">
                Lead: <span className="font-medium">{lead.name}</span>
              </p>
            ) : customer ? (
              <p className="flex items-center gap-2 text-[13.5px]">
                Customer: <span className="font-medium">{customer.name}</span>
                <button type="button" className="text-primary hover:underline" onClick={() => (setCustomer(null), setDirty(true))}>
                  Change
                </button>
              </p>
            ) : (
              <div className="relative">
                <Input value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Customer (search by name or phone)" aria-label="Customer" />
                {cands.length > 0 && (
                  <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-border bg-surface shadow-lg">
                    {cands.map((c) => (
                      <li key={c.id}>
                        <button type="button" className="w-full px-3 py-2 text-left text-[13.5px] hover:bg-surface-2" onClick={() => (setCustomer({ id: c.id, name: c.name }), setCands([]), setCq(""), setDirty(true))}>
                          {c.name}
                          {c.address && <span className="block text-[12px] text-muted-foreground">{c.address}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <div role="radiogroup" aria-label="Lights" className="inline-flex rounded-md border border-border p-0.5">
                {(["seasonal", "permanent"] as const).map((p) => (
                  <button key={p} type="button" role="radio" aria-checked={product === p} onClick={() => (setProduct(p), setDirty(true))} className={cn("rounded px-2.5 py-1 text-[13px] font-medium", product === p ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                    {PRODUCT_LABEL[p]}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-[13px]">
                Storeys
                <select value={storeys} onChange={(e) => (setStoreys(Number(e.target.value)), setDirty(true))} className="rounded-md border border-border bg-surface px-2 py-1">
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Runs" description={runs.length ? undefined : "Pick a run type above, then tap the map."} />
          {runs.length > 0 && (
            <ul className="divide-y divide-border">
              {runs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[13px]">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: RUN_COLOR[r.type] }} aria-hidden />
                  <span className="min-w-0 flex-1 font-medium">{RUN_LABEL[r.type]}</span>
                  {(r.type === "rake" || r.type === "hip") && (
                    <select aria-label="Roof pitch" value={r.pitch ?? DEFAULT_PITCH} onChange={(e) => update(r.id, { pitch: Number(e.target.value) })} className="rounded border border-border bg-surface px-1 py-0.5">
                      {PITCHES.filter((p) => p > 0).map((p) => (
                        <option key={p} value={p}>
                          {p}/12
                        </option>
                      ))}
                    </select>
                  )}
                  {(r.type === "arch" || r.type === "vertical" || r.type === "tree") && (
                    <label className="flex items-center gap-1">
                      <span className="sr-only">Height in feet</span>
                      <input type="number" min={0} step={0.5} value={r.heightFt ?? 0} onChange={(e) => update(r.id, { heightFt: Number(e.target.value) })} className="w-14 rounded border border-border bg-surface px-1 py-0.5" />
                      ft {r.type === "arch" ? "high" : "tall"}
                    </label>
                  )}
                  {(r.type === "vertical" || r.type === "tree" || COUNT_RUNS.includes(r.type)) && (
                    <label className="flex items-center gap-1">
                      ×
                      <input type="number" aria-label="How many" min={1} value={r.count ?? 1} onChange={(e) => update(r.id, { count: Math.max(1, Number(e.target.value)) })} className="w-12 rounded border border-border bg-surface px-1 py-0.5" />
                    </label>
                  )}
                  {r.type === "tree" && (
                    <select aria-label="Wrap" value={r.wrap ?? "trunk"} onChange={(e) => update(r.id, { wrap: e.target.value as Run["wrap"] })} className="rounded border border-border bg-surface px-1 py-0.5">
                      <option value="trunk">Trunk</option>
                      <option value="canopy">Trunk + canopy</option>
                    </select>
                  )}
                  <span className="w-16 text-right tabular-nums text-muted-foreground">{COUNT_RUNS.includes(r.type) ? `${r.count ?? 1} each` : ft(runAmount(r))}</span>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${RUN_LABEL[r.type]}`} onClick={() => change((rs) => rs.filter((x) => x.id !== r.id))}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Quote" description={`${quote.feet} ft of lights with the ${prices.wastePct}% waste allowance`} />
          <CardBody className="space-y-2 text-[13.5px]">
            {!priced && quote.lines.length > 0 && (
              <Alert tone="warning">
                No prices set yet.{" "}
                <Link href="/lighting/settings" className="font-medium text-primary hover:underline">
                  Set your price per foot
                </Link>
              </Alert>
            )}
            {quote.lines.map((l) => (
              <div key={l.type} className="flex justify-between gap-3">
                <span>
                  {l.label} <span className="text-muted-foreground">({l.amount} {l.unit} × {formatMoney(l.unitCents)})</span>
                </span>
                <span className="tabular-nums">{formatMoney(l.totalCents)}</span>
              </div>
            ))}
            {quote.minimumTopUpCents > 0 && (
              <div className="flex justify-between gap-3 text-muted-foreground">
                <span>Minimum job charge</span>
                <span className="tabular-nums">{formatMoney(quote.minimumTopUpCents)}</span>
              </div>
            )}
            <div className="flex justify-between gap-3 border-t border-border pt-2 font-semibold">
              <span>Total before tax</span>
              <span className="tabular-nums" data-testid="quote-total">
                {formatMoney(quote.totalCents)}
              </span>
            </div>
          </CardBody>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save measurement"}
          </Button>
          {canQuote &&
            (initial.estimateId && !dirty ? (
              <Button asChild variant="secondary">
                <Link href={`/estimates/${initial.estimateId}`}>
                  <FileText /> Open quote
                </Link>
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={quoteIt} disabled={saving || (!customer && !lead) || quote.lines.length === 0}>
                <FileText /> Make a quote
              </Button>
            ))}
        </div>
        {!customer && !lead && quote.lines.length > 0 && <p className="text-[12.5px] text-muted-foreground">Pick a customer to turn this into a quote.</p>}
      </div>
    </div>
  );
}

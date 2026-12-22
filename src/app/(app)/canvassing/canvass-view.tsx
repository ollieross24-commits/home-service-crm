"use client";
import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LayerGroup, Map as LMap, Marker } from "leaflet";
import { TZDate } from "@date-fns/tz";
import { BellRing, CalendarClock, Crosshair, Hexagon, Hand, MousePointerClick, PenLine, RotateCcw, Undo2, History, LocateFixed, MapPin, MessageSquareText, Pencil, Play, Plus, Radio, Shapes, Trash2, Trophy, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { strokeToOutline } from "@/lib/simplify-path";
import { inPolygon, KNOCK_STATE, knockState, SYSTEM_CANVASS_STATUSES, type KnockState } from "@/lib/canvass";
import type { SessionStats } from "@/server/domain/canvassing";
import { AreaTextPanel, KnockPill, restLine, SessionChip, SessionDialog, SessionsList, StartKnockingDialog, TerritoryForm, TerritoryList, type Territory } from "./knock";
import type { RevisitInput } from "./actions";
import { deletePinAction, dropPinAction, historyAction, leadFromPinAction, logVisitAction, setRevisitAction, shareLocationAction, stopSharingAction, updatePinAction } from "./actions";
import { placeAtAction } from "@/app/(app)/crm-actions";
import { escapeHtml } from "@/lib/html";

type Status = { id: string; key: string; label: string; color: string };
type Pin = { id: string; lat: number; lng: number; address: string | null; statusId: string | null; note: string | null; visits: number; lastVisitedAt: string | null; lastVisitedBy: string | null; leadId: string | null; createdBy: string | null; revisitAt: string | null; revisitBy: string | null; revisitName: string | null; revisitRemind: string };
type Props = {
  me: string;
  perms: { manage: boolean; createLead: boolean; seeTeam: boolean; textArea: boolean };
  statuses: Status[];
  pins: Pin[];
  territories: Territory[];
  team: { userId: string; name: string; lat: number; lng: number; at: string }[];
  board: { period: string; rows: { userId: string; name: string; doors: number; contacts: number; sales: number; leads: number }[] };
  members: { userId: string; name: string }[];
  focusDoor: string | null;
  focusTerritory: string | null;
  /** "Knock nearby" from a job: open on this spot and ring it. */
  focusPoint: { lat: number; lng: number; zoom: number } | null;
  initialView: "map" | "territories";
  session: SessionStats | null;
  sessions: SessionStats[];
  currency?: string;
  showRevisits: boolean;
  tz: string;
};

const PEI: [number, number] = [46.25, -63.13];
/** A new door isn't saved until a status is tapped; `n` keeps its panel (and any note) while the pin is dragged. */
type Selection = { kind: "pin"; pin: Pin } | { kind: "new"; lat: number; lng: number; n: number; snapped?: boolean } | null;

const GHOST_HTML = `<div class="cv-ghost"><span></span></div>`;
/** Metres between two points (short distances). */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const k = 111_320;
  return Math.hypot((a.lat - b.lat) * k, (a.lng - b.lng) * k * Math.cos((a.lat * Math.PI) / 180));
}
/** Snap a tap onto the house the address belongs to, but only when it's clearly that house. */
const SNAP_WITHIN_M = 30;

// Small white glyphs so a pin reads without the legend. Unknown (custom) statuses get a plain dot.
const GLYPH: Record<string, string> = {
  sold: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  not_interested: '<path d="M7 7l10 10M17 7L7 17"/>',
  come_back: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  interested: '<path d="M12 6v12M6 12h12"/>',
  quoted: '<path d="M15.5 8.5c-.6-1.2-1.9-2-3.5-2-2 0-3.5 1-3.5 2.6 0 3.6 7 1.9 7 5.4 0 1.6-1.5 2.9-3.5 2.9-1.7 0-3.1-.8-3.7-2.1M12 4.5v15"/>',
  do_not_knock: '<circle cx="12" cy="12" r="7"/><path d="M7 17L17 7"/>',
  lead: '<path d="M4.5 7.5h15v9h-15z"/><path d="M4.5 7.5l7.5 6 7.5-6"/>',
};
const CLUSTER_UNTIL = 16;
const DOT = '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>';

/** yyyy-mm-dd of an instant in the business's time zone */
const dayKey = (d: Date, tz: string) => d.toLocaleDateString("en-CA", { timeZone: tz });
function whenLabel(iso: string, tz: string) {
  const d = new Date(iso);
  const k = dayKey(d, tz);
  const today = dayKey(new Date(), tz);
  const tomorrow = dayKey(new Date(Date.now() + 86_400_000), tz);
  const time = d.toLocaleTimeString("en-CA", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  if (k < today) return { label: `Overdue · ${d.toLocaleDateString("en-CA", { timeZone: tz, month: "short", day: "numeric" })}`, tone: "late" as const, short: "Overdue" };
  if (k === today) return { label: `Today at ${time}`, tone: "today" as const, short: `Today ${time}` };
  if (k === tomorrow) return { label: `Tomorrow at ${time}`, tone: "soon" as const, short: `Tmrw ${time}` };
  const date = d.toLocaleDateString("en-CA", { timeZone: tz, weekday: "short", month: "short", day: "numeric" });
  return { label: `${date} at ${time}`, tone: "later" as const, short: d.toLocaleDateString("en-CA", { timeZone: tz, month: "short", day: "numeric" }) };
}
const isDue = (pin: Pin, tz: string) => !!pin.revisitAt && dayKey(new Date(pin.revisitAt), tz) <= dayKey(new Date(), tz);

function pinIcon(leaflet: typeof import("leaflet"), s: Status | undefined, pin: Pin, opts: { selected: boolean; due: boolean; showDate: string | null }) {
  const key = s?.key ?? "";
  const quiet = key === "not_home";
  const size = quiet ? 14 : 24;
  const glyph = quiet ? "" : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[key] ?? DOT}</svg>`;
  const cls = ["cv-pin", quiet && "cv-pin--quiet", opts.selected && "cv-pin--sel", opts.due && "cv-pin--due"].filter(Boolean).join(" ");
  const date = opts.showDate ? `<span class="cv-pin__date">${opts.showDate}</span>` : "";
  return leaflet.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2], html: `<div class="${cls}" style="--c:${s?.color ?? "#64748b"}">${glyph}${date}</div>` });
}

function getPosition(): Promise<GeolocationPosition | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((r) => navigator.geolocation.getCurrentPosition(r, () => r(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }));
}

export function CanvassView(p: Props) {
  const router = useRouter();
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layers = useRef<{ pins: LayerGroup; terr: LayerGroup; team: LayerGroup; draw: LayerGroup; ghost: LayerGroup } | null>(null);
  const L = useRef<typeof import("leaflet") | null>(null);
  const [ready, setReady] = useState(false);
  const [sel, setSel] = useState<Selection>(() => {
    const focus = p.focusDoor ? p.pins.find((x) => x.id === p.focusDoor) : undefined;
    return focus ? { kind: "pin", pin: focus } : null;
  });
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [drawing, setDrawing] = useState<[number, number][] | null>(null);
  const [drawFor, setDrawFor] = useState<"territory" | "text">("territory");
  /** Freehand: press and drag around the area. Corners: tap each corner. */
  const [drawMode, setDrawMode] = useState<"free" | "corners">("free");
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  const [editT, setEditT] = useState<Territory | null>(null);
  const [texting, setTexting] = useState<Territory | null>(null);
  const [sharing, setSharing] = useState(false);
  const [tab, setTab] = useState<"door" | "areas" | "sessions" | "board">(p.initialView === "territories" ? "areas" : "door");
  const [colorBy, setColorBy] = useState<"outcome" | "timing">("outcome");
  const [hiddenK, setHiddenK] = useState<Set<KnockState>>(new Set());
  const [startOpen, setStartOpen] = useState(false);
  const [sessionOpen, setSessionOpen] = useState(false);
  const live = sharing || !!p.session;
  const [onlyRevisits, setOnlyRevisits] = useState(p.showRevisits);
  const [zoom, setZoom] = useState(12);
  const revisits = useMemo(
    () => p.pins.filter((x) => x.revisitAt && (p.perms.manage || x.revisitBy === p.me)).sort((a, b) => a.revisitAt!.localeCompare(b.revisitAt!)),
    [p.pins, p.perms.manage, p.me],
  );
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const x of p.pins) if (x.statusId) c.set(x.statusId, (c.get(x.statusId) ?? 0) + 1);
    return c;
  }, [p.pins]);
  const statusById = useMemo(() => new Map(p.statuses.map((s) => [s.id, s])), [p.statuses]);
  const kCounts = useMemo(() => {
    const c: Record<KnockState, number> = { rest: 0, almost: 0, ready: 0 };
    for (const x of p.pins) c[knockState(x.lastVisitedAt)]++;
    return c;
  }, [p.pins]);
  /** Doors logged inside each territory, and how many of them are resting. */
  const doorsIn = useMemo(() => {
    const m = new Map<string, { total: number; rest: number }>();
    for (const t of p.territories) {
      const inside = p.pins.filter((x) => inPolygon(x.lat, x.lng, t.polygon));
      m.set(t.id, { total: inside.length, rest: inside.filter((x) => knockState(x.lastVisitedAt) === "rest").length });
    }
    return m;
  }, [p.pins, p.territories]);
  // Keep the open door in sync with fresh data after each save.
  const current: Selection = sel?.kind === "pin" ? (() => {
    const fresh = p.pins.find((x) => x.id === sel.pin.id);
    return fresh ? { kind: "pin", pin: fresh } : null;
  })() : sel;
  const newCount = useRef(0);
  const drawingRef = useRef(drawing);
  const modeRef = useRef(drawMode);
  useEffect(() => {
    drawingRef.current = drawing;
    modeRef.current = drawMode;
  }, [drawing, drawMode]);

  // create the map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const leaflet = (await import("leaflet")).default;
      if (cancelled || !mapEl.current || map.current) return;
      L.current = leaflet;
      const m = leaflet.map(mapEl.current, { zoomControl: false }).setView(PEI, 12);
      leaflet.control.zoom({ position: "topright" }).addTo(m);
      leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "cv-tiles", attribution: "&copy; OpenStreetMap contributors" }).addTo(m);
      layers.current = { terr: leaflet.layerGroup().addTo(m), pins: leaflet.layerGroup().addTo(m), team: leaflet.layerGroup().addTo(m), draw: leaflet.layerGroup().addTo(m), ghost: leaflet.layerGroup().addTo(m) };
      m.on("click", (e) => {
        if (drawingRef.current) {
          if (modeRef.current === "corners") setDrawing([...drawingRef.current, [e.latlng.lat, e.latlng.lng]]);
        }
        else {
          // A second tap while a new door is open just moves its pin; nothing is saved until a status is picked.
          const lat = e.latlng.lat;
          const lng = e.latlng.lng;
          setSel((cur) => (cur?.kind === "new" ? { ...cur, lat, lng, snapped: false } : { kind: "new", lat, lng, n: ++newCount.current }));
          setTab("door");
        }
      });
      m.on("zoomend", () => setZoom(m.getZoom()));
      map.current = m;
      setReady(true);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // fit to pins the first time
  const fitted = useRef(false);
  useEffect(() => {
    if (!ready || fitted.current || !L.current || !map.current) return;
    fitted.current = true;
    const focus = p.focusDoor ? p.pins.find((x) => x.id === p.focusDoor) : undefined;
    if (focus) {
      map.current.setView([focus.lat, focus.lng], 18);
      return;
    }
    const spot = p.focusPoint;
    if (spot) {
      map.current.setView([spot.lat, spot.lng], spot.zoom);
      // Taps go through the ring, so the house itself can still be logged.
      L.current
        .circleMarker([spot.lat, spot.lng], { radius: 16, color: "#0f766e", weight: 3, fillColor: "#0f766e", fillOpacity: 0.12, interactive: false })
        .bindTooltip("This job", { permanent: true, direction: "top", offset: [0, -16], className: "cv-here" })
        .addTo(map.current);
      return;
    }
    // A rep's map opens on their own territory (or the one a notification pointed at).
    const area = p.territories.find((t) => t.id === p.focusTerritory) ?? (!p.perms.manage ? p.territories : null);
    const shapes = Array.isArray(area) ? area : area ? [area] : [];
    if (shapes.length) {
      map.current.fitBounds(L.current.latLngBounds(shapes.flatMap((t) => t.polygon)).pad(0.1), { maxZoom: 17 });
      return;
    }
    const pts = onlyRevisits && revisits.length ? revisits : p.pins;
    if (pts.length) map.current.fitBounds(L.current.latLngBounds(pts.map((x) => [x.lat, x.lng])).pad(0.2), { maxZoom: 17 });
  }, [ready, p.pins, p.focusDoor, p.focusPoint, p.focusTerritory, p.territories, p.perms.manage, onlyRevisits, revisits]);

  const selectedId = current?.kind === "pin" ? current.pin.id : null;

  // draw pins
  useEffect(() => {
    const lg = layers.current?.pins;
    if (!ready || !lg || !L.current) return;
    lg.clearLayers();
    const mine = (x: Pin) => p.perms.manage || x.revisitBy === p.me;
    const timing = colorBy === "timing";
    const visible = p.pins.filter(
      (pin) => !(timing ? hiddenK.has(knockState(pin.lastVisitedAt)) : pin.statusId && hidden.has(pin.statusId)) && !(onlyRevisits && !(pin.revisitAt && mine(pin))),
    );
    // Zoomed out, doors that would sit on top of each other become one count bubble. Tap it to zoom in.
    const singles: Pin[] = [];
    if (zoom >= CLUSTER_UNTIL || !map.current) singles.push(...visible);
    else {
      const cells = new Map<string, Pin[]>();
      for (const pin of visible) {
        const pt = map.current.project([pin.lat, pin.lng], zoom);
        const k = `${Math.floor(pt.x / 46)}:${Math.floor(pt.y / 46)}`;
        cells.set(k, [...(cells.get(k) ?? []), pin]);
      }
      for (const group of cells.values()) {
        if (group.length === 1 || group.some((x) => x.id === selectedId)) {
          singles.push(...group);
          continue;
        }
        const lat = group.reduce((t, x) => t + x.lat, 0) / group.length;
        const lng = group.reduce((t, x) => t + x.lng, 0) / group.length;
        const due = group.some((x) => isDue(x, p.tz) && mine(x));
        const size = group.length > 99 ? 40 : group.length > 9 ? 34 : 30;
        const leaflet = L.current;
        const c = leaflet.marker([lat, lng], {
          icon: leaflet.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2], html: `<div class="cv-cluster${due ? " cv-cluster--due" : ""}">${group.length}</div>` }),
          title: `${group.length} doors here. Zoom in`,
          keyboard: true,
          zIndexOffset: due ? 400 : 200,
        });
        c.on("click", (e) => {
          leaflet.DomEvent.stopPropagation(e);
          map.current?.fitBounds(leaflet.latLngBounds(group.map((x) => [x.lat, x.lng])).pad(0.3), { maxZoom: CLUSTER_UNTIL + 1 });
        });
        c.addTo(lg);
      }
    }
    for (const pin of singles) {
      const real = pin.statusId ? statusById.get(pin.statusId) : undefined;
      // Knock timing keeps the outcome's glyph but paints the door by how long since it was knocked.
      const s = timing && real ? { ...real, key: real.key === "not_home" ? "_" : real.key, color: KNOCK_STATE[knockState(pin.lastVisitedAt)].color } : real;
      const due = isDue(pin, p.tz) && mine(pin);
      const selected = pin.id === selectedId;
      const mk: Marker = L.current.marker([pin.lat, pin.lng], {
        icon: pinIcon(L.current, s, pin, { selected, due, showDate: onlyRevisits && pin.revisitAt ? whenLabel(pin.revisitAt, p.tz).short : null }),
        zIndexOffset: selected ? 1000 : due ? 500 : s?.key === "not_home" ? -100 : 0,
        keyboard: true,
        title: `${pin.address ?? "Door"}: ${real?.label ?? "No status"}`,
      });
      mk.bindTooltip(`${escapeHtml(pin.address ?? "Door")} · ${escapeHtml(timing ? KNOCK_STATE[knockState(pin.lastVisitedAt)].label : (real?.label ?? ""))}${pin.revisitAt ? ` · back ${whenLabel(pin.revisitAt, p.tz).label}` : ""}`, { direction: "top", offset: [0, -10] });
      mk.on("click", (e) => {
        L.current!.DomEvent.stopPropagation(e);
        setSel({ kind: "pin", pin });
        setTab("door");
      });
      mk.addTo(lg);
    }
  }, [ready, p.pins, hidden, hiddenK, colorBy, statusById, onlyRevisits, selectedId, p.perms.manage, p.me, p.tz, zoom]);

  const ghostAt = useRef<[number, number] | null>(null);
  /** Keep the new pin clear of the buttons along the top and the filter chips along the bottom. */
  const keepGhostInView = () => {
    if (ghostAt.current) map.current?.panInside(ghostAt.current, { paddingTopLeft: [40, 110], paddingBottomRight: [40, 80] });
  };

  // The new door's pin: pulsing, draggable, and nothing saved until a status is tapped.
  const ghostLat = current?.kind === "new" ? current.lat : null;
  const ghostLng = current?.kind === "new" ? current.lng : null;
  useEffect(() => {
    const lg = layers.current?.ghost;
    if (!ready || !lg || !L.current) return;
    lg.clearLayers();
    if (ghostLat === null || ghostLng === null) return;
    const mk = L.current.marker([ghostLat, ghostLng], {
      icon: L.current.divIcon({ className: "", iconSize: [30, 30], iconAnchor: [15, 15], html: GHOST_HTML }),
      draggable: true,
      keyboard: true,
      title: "New door (drag to move)",
      zIndexOffset: 2000,
    });
    mk.on("dragend", () => {
      const { lat, lng } = mk.getLatLng();
      setSel((cur) => (cur?.kind === "new" ? { ...cur, lat, lng, snapped: false } : cur));
    });
    mk.addTo(lg);
    ghostAt.current = [ghostLat, ghostLng];
    keepGhostInView();
    return () => {
      ghostAt.current = null;
    };
  }, [ready, ghostLat, ghostLng]);

  // The map gets shorter when the door panel opens on a phone; tell Leaflet, then keep the new pin in view.
  useEffect(() => {
    if (!ready || !mapEl.current) return;
    const ro = new ResizeObserver(() => {
      map.current?.invalidateSize({ pan: false });
      keepGhostInView();
    });
    ro.observe(mapEl.current);
    return () => ro.disconnect();
  }, [ready]);

  const newDoor = (lat: number, lng: number) => {
    setSel({ kind: "new", lat, lng, n: ++newCount.current });
    setTab("door");
  };

  const goTo = (pin: Pin) => {
    map.current?.setView([pin.lat, pin.lng], Math.max(map.current.getZoom(), 17));
    setSel({ kind: "pin", pin });
    setTab("door");
  };

  // territories + team + drawing
  useEffect(() => {
    const ls = layers.current;
    if (!ready || !ls || !L.current) return;
    ls.terr.clearLayers();
    const esc = (x: string) => x.replace(/[<>&"]/g, "");
    for (const t of p.territories) {
      const k = KNOCK_STATE[knockState(t.lastWorkedAt)];
      const poly = L.current.polygon(t.polygon, { color: k.color, weight: 2.5, fillColor: k.color, fillOpacity: 0.13, dashArray: t.assignedTo ? undefined : "6 5" });
      poly
        .bindTooltip(`<span class="cv-terr__name"><i style="background:${esc(t.color)}"></i>${esc(t.name)}</span><span class="cv-terr__state" style="background:${k.color}">${k.label}</span>`, {
          permanent: true,
          direction: "center",
          className: "cv-terr",
          interactive: false,
        })
        .addTo(ls.terr);
    }
    ls.team.clearLayers();
    for (const m of p.team) L.current.marker([m.lat, m.lng], { icon: L.current.divIcon({ className: "", html: `<div style="background:#0f766e;color:#fff;border-radius:999px;padding:2px 8px;font:600 11px system-ui;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.3)">${m.name.replace(/[<>&]/g, "")}</div>` }) }).addTo(ls.team);
    ls.draw.clearLayers();
    const c = drawFor === "text" ? "#7c3aed" : "#0ea5e9";
    if (stroke?.length) L.current.polyline(stroke, { color: c, weight: 3 }).addTo(ls.draw);
    else if (drawing?.length) {
      (drawing.length >= 3 ? L.current.polygon(drawing, { color: c, dashArray: "4 4", fillOpacity: 0.12 }) : L.current.polyline(drawing, { color: c, dashArray: "4 4" })).addTo(ls.draw);
      // Each corner can be dragged to fine-tune the outline.
      const handle = L.current.divIcon({ className: "", iconSize: [18, 18], iconAnchor: [9, 9], html: `<div class="cv-handle" style="border-color:${c}"></div>` });
      drawing.forEach((pt, i) => {
        const mk = L.current!.marker(pt, { icon: handle, draggable: true, keyboard: false, title: "Drag to move this corner" }).addTo(ls.draw);
        mk.on("dragend", () => {
          const ll = mk.getLatLng();
          setDrawing((d) => (d ? d.map((x, j) => (j === i ? ([ll.lat, ll.lng] as [number, number]) : x)) : d));
        });
      });
    }
  }, [ready, p.territories, p.team, drawing, drawFor, stroke]);

  // Freehand: while the outline is empty, a press-and-drag on the map draws it. The map stops panning until the shape is done.
  const freehand = drawing !== null && drawMode === "free" && drawing.length === 0;
  useEffect(() => {
    const m = map.current;
    const el = mapEl.current;
    if (!freehand || !m || !el) return;
    m.dragging.disable();
    m.doubleClickZoom.disable();
    let id: number | null = null;
    let pts: { x: number; y: number }[] = [];
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const toLatLng = (q: { x: number; y: number }) => {
      const ll = m.containerPointToLatLng([q.x, q.y]);
      return [ll.lat, ll.lng] as [number, number];
    };
    const down = (e: PointerEvent) => {
      if (id !== null) return void (id = null, pts = [], setStroke(null)); // a second finger cancels
      if ((e.target as HTMLElement).closest(".leaflet-control")) return;
      id = e.pointerId;
      pts = [local(e)];
      el.setPointerCapture(e.pointerId);
      setStroke([toLatLng(pts[0])]);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const q = local(e);
      const last = pts[pts.length - 1];
      if (Math.hypot(q.x - last.x, q.y - last.y) < 4) return;
      pts.push(q);
      setStroke(pts.map(toLatLng));
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      setStroke(null);
      const keep = strokeToOutline(pts);
      if (keep.length < 3) return void toast("Draw a loop around the area.");
      setDrawing(keep.map((i) => toLatLng(pts[i])));
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      m.dragging.enable();
      m.doubleClickZoom.enable();
    };
  }, [freehand]);

  const showTerritory = (t: Territory) => {
    if (!L.current || !map.current) return;
    map.current.fitBounds(L.current.latLngBounds(t.polygon).pad(0.1), { maxZoom: 18 });
  };
  const stopDrawing = () => {
    setDrawing(null);
    setStroke(null);
    setEditT(null);
    setTexting(null);
  };
  const beginDraw = (purpose: "territory" | "text") => {
    stopDrawing();
    setDrawFor(purpose);
    setDrawing([]);
  };
  const reshape = (t: Territory) => {
    stopDrawing();
    setEditT(t);
    setDrawFor("territory");
    setDrawing(t.polygon);
    showTerritory(t);
  };

  // While knocking, the numbers in the corner keep up with what the rep logs (and what the office sees).
  useEffect(() => {
    if (!p.session) return;
    const t = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [p.session, router]);

  // share location every minute while the page is open (stops when you leave)
  useEffect(() => {
    if (!live) return;
    let alive = true;
    const send = async () => {
      const pos = await getPosition();
      if (alive && pos) await shareLocationAction(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy ?? null);
    };
    void send();
    const t = setInterval(send, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
      void stopSharingAction();
    };
  }, [live]);

  const locate = useCallback(async (): Promise<GeolocationPosition | null> => {
    const pos = await getPosition();
    if (!pos) {
      toast.error("Location isn't available. Allow location access for this site.");
      return null;
    }
    map.current?.setView([pos.coords.latitude, pos.coords.longitude], 18);
    return pos;
  }, []);

  return (
    <div className="-mx-4 -mb-28 -mt-5 flex h-[calc(100dvh-56px-88px)] lg:-my-5 lg:h-[calc(100dvh-56px)] flex-col sm:-mx-6 lg:-mx-8 lg:flex-row">
      {/* Leaflet adds its own classes to the map element, so React must never re-render its className. */}
      <div className={cn("cv-map relative isolate min-h-[45vh] flex-1", zoom < 14 && "cv-far", freehand && "cv-drawing")}>
        <div ref={mapEl} className="absolute inset-0 z-0" aria-label="Canvassing map" role="application" />
        <div className="absolute left-3 top-3 z-[500] flex flex-wrap gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => void locate()}>
            <LocateFixed /> Me
          </Button>
          <Button
            size="sm"
            onClick={async () => {
              const pos = await locate();
              if (pos) newDoor(pos.coords.latitude, pos.coords.longitude);
            }}
          >
            <Crosshair /> Door here
          </Button>
          {!p.session && (
            <Button size="sm" variant={sharing ? "primary" : "secondary"} onClick={() => setSharing((s) => !s)} aria-pressed={sharing}>
              <Radio /> {sharing ? "Sharing location" : "Share location"}
            </Button>
          )}
          {drawing ? (
            <Button size="sm" variant="secondary" onClick={stopDrawing}>
              <X /> Cancel drawing
            </Button>
          ) : (
            <>
              {p.perms.manage && (
                <Button size="sm" variant="secondary" onClick={() => beginDraw("territory")} aria-label="Territory">
                  <Hexagon /> <span className="max-sm:hidden">Territory</span>
                </Button>
              )}
              {p.perms.textArea && (
                <Button size="sm" variant="secondary" onClick={() => (beginDraw("text"), setTab("areas"))} aria-label="Text an area">
                  <MessageSquareText /> <span className="max-sm:hidden">Text an area</span>
                </Button>
              )}
            </>
          )}
        </div>
        {drawing && (
          <div className="absolute inset-x-3 bottom-3 z-[600] mx-auto flex max-w-md flex-col gap-2 rounded-2xl border border-border bg-surface/95 p-2.5 shadow-xl backdrop-blur" role="toolbar" aria-label="Drawing">
            <p className="px-1 text-[13px] font-medium" aria-live="polite">
              {stroke
                ? "Keep going, then let go to close the shape."
                : drawing.length >= 3
                  ? "Drag the dots to adjust. Redraw to start over."
                  : drawMode === "free"
                    ? `Press and drag around the ${drawFor === "text" ? "houses to text" : "area"}.`
                    : `Tap each corner of the ${drawFor === "text" ? "area to text" : "area"} (${drawing.length} so far).`}
            </p>
            <div className="flex items-center gap-1.5">
              <div className="flex rounded-lg bg-surface-2 p-0.5" role="radiogroup" aria-label="How to draw">
                {(
                  [
                    ["free", "Draw", PenLine],
                    ["corners", "Tap corners", MousePointerClick],
                  ] as const
                ).map(([k, l, Icon]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={drawMode === k}
                    onClick={() => (setDrawMode(k), drawing.length && drawing.length < 3 && setDrawing([]))}
                    className={cn("flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[12.5px]", drawMode === k ? "bg-surface font-medium shadow-sm" : "text-muted-foreground")}
                  >
                    <Icon className="size-3.5" aria-hidden /> {l}
                  </button>
                ))}
              </div>
              <span className="flex-1" />
              {drawMode === "corners" && drawing.length > 0 && drawing.length < 3 && (
                <Button size="sm" variant="ghost" onClick={() => setDrawing(drawing.slice(0, -1))} aria-label="Undo last corner">
                  <Undo2 />
                </Button>
              )}
              {drawing.length >= 3 && (
                <Button size="sm" variant="secondary" onClick={() => setDrawing([])}>
                  <RotateCcw /> Redraw
                </Button>
              )}
              {freehand && (
                <span className="flex items-center gap-1 text-[11.5px] text-muted-foreground max-sm:hidden">
                  <Hand className="size-3.5" aria-hidden /> Map is paused
                </span>
              )}
            </div>
          </div>
        )}
        {!p.session && !drawing && (
          <div className="absolute right-3 top-3 z-[500] max-lg:top-auto max-lg:bottom-14">
            <Button className="shadow-lg" onClick={() => setStartOpen(true)}>
              <Play /> Start knocking
            </Button>
          </div>
        )}
        {p.session && (
          <div className="absolute bottom-14 left-3 z-[500]">
            <SessionChip s={p.session} onOpen={() => setSessionOpen(true)} />
          </div>
        )}
        <StartKnockingDialog open={startOpen} onOpenChange={setStartOpen} onStarted={() => router.refresh()} />
        {p.session && <SessionDialog s={p.session} currency={p.currency ?? "CAD"} open={sessionOpen} onOpenChange={setSessionOpen} onStopped={() => router.refresh()} />}
        <div className="absolute bottom-3 left-3 right-3 z-[500] flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          <div className="flex shrink-0 rounded-full border border-border bg-surface/95 p-0.5 shadow-sm" role="radiogroup" aria-label="Colour doors by">
            {(
              [
                ["outcome", "Outcome"],
                ["timing", "Knock timing"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={colorBy === k} onClick={() => setColorBy(k)} className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-medium", colorBy === k ? "bg-foreground text-background" : "text-muted-foreground")}>
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={onlyRevisits}
            onClick={() => setOnlyRevisits((o) => !o)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium shadow-sm",
              onlyRevisits ? "border-warning bg-warning text-white" : "border-border bg-surface/95",
            )}
          >
            <CalendarClock className="size-3.5" /> Come-backs <span className="tabular opacity-80">{revisits.length}</span>
          </button>
          {colorBy === "timing" &&
            (Object.keys(KNOCK_STATE) as KnockState[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={!hiddenK.has(k)}
                onClick={() => setHiddenK((h) => (h.has(k) ? new Set([...h].filter((x) => x !== k)) : new Set([...h, k])))}
                className={cn("flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface/95 px-2.5 py-1 text-[12px] shadow-sm", hiddenK.has(k) && "opacity-40 line-through")}
              >
                <span className="size-3 rounded-full" style={{ background: KNOCK_STATE[k].color }} aria-hidden />
                {KNOCK_STATE[k].label} <span className="tabular text-subtle-foreground">{kCounts[k]}</span>
              </button>
            ))}
          {colorBy === "outcome" && p.statuses.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={!hidden.has(s.id)}
              onClick={() => setHidden((h) => (h.has(s.id) ? new Set([...h].filter((x) => x !== s.id)) : new Set([...h, s.id])))}
              className={cn("flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface/95 px-2.5 py-1 text-[12px] shadow-sm", hidden.has(s.id) && "opacity-40 line-through")}
            >
              <span className="grid size-3.5 place-items-center rounded-full text-white" style={{ background: s.color }} dangerouslySetInnerHTML={{ __html: s.key === "not_home" ? "" : `<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${GLYPH[s.key] ?? DOT}</svg>` }} />
              {s.label} <span className="tabular text-subtle-foreground">{counts.get(s.id) ?? 0}</span>
            </button>
          ))}
        </div>
      </div>
      <aside className="max-h-[55vh] w-full overflow-y-auto border-t border-border bg-surface lg:max-h-none lg:w-96 lg:border-l lg:border-t-0">
        <div className="sticky top-0 z-10 flex border-b border-border bg-surface" role="tablist">
          {(
            [
              ["door", "Door", "Door", MapPin],
              ["areas", "Territories", "Areas", Shapes],
              ["sessions", "Sessions", "Sessions", History],
              ["board", "Leaderboard", "Board", Trophy],
            ] as const
          ).map(([k, name, short, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} aria-label={name} className={cn("flex flex-1 items-center justify-center gap-1 px-2 py-2.5 text-[13px]", tab === k ? "border-b-2 border-primary font-medium" : "text-muted-foreground")} onClick={() => setTab(k)}>
              <Icon className="size-4" aria-hidden /> {short}
            </button>
          ))}
        </div>
        {drawing && drawFor === "territory" && !editT && <TerritoryForm points={drawing} members={p.members} onCancel={stopDrawing} onDone={() => (stopDrawing(), router.refresh())} />}
        {editT && <TerritoryForm key={editT.id} points={drawing ?? editT.polygon} initial={editT} members={p.members} onCancel={stopDrawing} onDone={() => (stopDrawing(), router.refresh())} />}
        {drawing && drawFor === "text" && <AreaTextPanel polygon={drawing} label={null} onCancel={stopDrawing} onDone={stopDrawing} />}
        {texting && <AreaTextPanel key={texting.id} polygon={texting.polygon} label={texting.name} onCancel={stopDrawing} onDone={stopDrawing} />}
        {tab === "board" ? (
          <Leaderboard board={p.board} />
        ) : tab === "sessions" ? (
          <SessionsList sessions={p.sessions} me={p.me} manage={p.perms.manage} />
        ) : tab === "areas" ? (
          <TerritoryList
            territories={p.territories}
            doorsIn={doorsIn}
            me={p.me}
            manage={p.perms.manage}
            textArea={p.perms.textArea}
            onShow={showTerritory}
            onEdit={reshape}
            onText={(t) => (stopDrawing(), setTexting(t), showTerritory(t))}
            onChanged={() => router.refresh()}
          />
        ) : current?.kind === "new" ? (
          <NewDoorPanel
            key={`new-${current.n}`}
            sel={current}
            statuses={p.statuses}
            members={p.members}
            perms={p.perms}
            me={p.me}
            tz={p.tz}
            onClose={() => setSel(null)}
            onSaved={() => router.refresh()}
            onSnap={(lat, lng) => setSel((cur) => (cur?.kind === "new" && cur.n === current.n ? { ...cur, lat, lng, snapped: true } : cur))}
          />
        ) : current ? (
          <DoorPanel key={current.pin.id} sel={current} statuses={p.statuses} statusById={statusById} perms={p.perms} me={p.me} members={p.members} tz={p.tz} onClose={() => setSel(null)} onSaved={() => router.refresh()} />
        ) : (
          <div className="space-y-3 p-4 text-[13.5px] text-muted-foreground">
            <p>Tap a door on the map, or press “Door here” to log the house you&apos;re standing at.</p>
            <ComeBacks pins={revisits} tz={p.tz} me={p.me} statusById={statusById} onPick={goTo} />
            <p>{p.pins.length} doors on the map.</p>
            <div className="rounded-lg border border-border p-3">
              <p className="mb-1.5 font-medium text-foreground">When to knock again</p>
              <ul className="space-y-1">
                {(Object.keys(KNOCK_STATE) as KnockState[]).map((k) => (
                  <li key={k} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: KNOCK_STATE[k].color }} aria-hidden />
                    <span className="font-medium text-foreground">{KNOCK_STATE[k].label}</span>
                    <span>{k === "rest" ? "knocked in the last 3 months" : k === "almost" ? "3 to 4 months ago" : "4+ months ago"}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5">Houses without a pin haven&apos;t been knocked, so they&apos;re fine to knock.</p>
            </div>
            {p.perms.seeTeam && <p>{p.team.length ? `${p.team.length} teammate(s) sharing location now.` : "Nobody else is sharing their location right now."}</p>}
          </div>
        )}
      </aside>
    </div>
  );
}

/** Small round status mark with its glyph, the same as on the map. */
function StatusMark({ s, size = 22 }: { s: Status; size?: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full text-white"
      style={{ background: s.color, width: size, height: size }}
      dangerouslySetInnerHTML={{
        __html: s.key === "not_home" ? "" : `<svg viewBox="0 0 24 24" width="${Math.round(size * 0.62)}" height="${Math.round(size * 0.62)}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${GLYPH[s.key] ?? DOT}</svg>`,
      }}
    />
  );
}

const isTyping = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/**
 * Logging a new door: the address fills in by itself, one tap on what happened saves it, and Undo takes it back.
 * Statuses come first so they're on screen without scrolling at the door.
 */
function NewDoorPanel({
  sel,
  statuses,
  members,
  perms,
  me,
  tz,
  onClose,
  onSaved,
  onSnap,
}: {
  sel: Extract<NonNullable<Selection>, { kind: "new" }>;
  statuses: Status[];
  members: Props["members"];
  perms: Props["perms"];
  me: string;
  tz: string;
  onClose: () => void;
  onSaved: () => void;
  onSnap: (lat: number, lng: number) => void;
}) {
  const [pending, start] = useTransition();
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [finding, setFinding] = useState(true);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [asking, setAsking] = useState<string | null>(null); // come-back status id waiting for a date
  const typed = useRef(false);
  const choices = statuses.filter((s) => !SYSTEM_CANVASS_STATUSES.includes(s.key));
  const { lat, lng, snapped } = sel;

  // Look up the street address wherever the pin is; snap onto the house when the tap was just beside it.
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const p = await placeAtAction(lat, lng).catch(() => null);
      if (!alive) return;
      setFinding(false);
      if (p?.label && !typed.current) setAddress([p.line1, p.city].filter(Boolean).join(", ") || p.label);
      const house = p?.match && p.line1 && /^\d/.test(p.line1) ? p.match : null;
      if (house && !snapped) {
        const d = metres(house, { lat, lng });
        if (d > 0.5 && d <= SNAP_WITHIN_M) onSnap(house.lat, house.lng);
      }
    }, 150);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // onSnap is stable for this panel's door; re-running on it would look the address up again for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, snapped]);

  const save = (s: Status, revisit: RevisitInput = null) =>
    start(async () => {
      const r = await dropPinAction({ lat, lng, statusId: s.id, address: address.trim() || undefined, note: note.trim() || undefined, revisit });
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      navigator.vibrate?.(12);
      const id = r.data?.id;
      const where = address.trim() || "Door";
      toast.success(revisit ? `${s.label}: ${where}. ${remindText(revisit, tz)}` : `${s.label}: ${where}`, {
        action: id
          ? {
              label: "Undo",
              onClick: async () => {
                const u = await deletePinAction(id);
                if (u.ok) toast("Door removed");
                else toast.error(u.message);
                onSaved();
              },
            }
          : undefined,
      });
      onSaved();
      onClose();
    });

  const tap = (s: Status) => (s.key === "come_back" ? setAsking(s.id) : save(s));

  // On a keyboard: 1-9 picks a status, N adds a note, Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || asking || pending) return;
      if (e.key === "Escape") return onClose();
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        return setNoteOpen(true);
      }
      const i = Number(e.key) - 1;
      if (Number.isInteger(i) && i >= 0 && i < choices.length) {
        e.preventDefault();
        tap(choices[i]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-start gap-2">
        <MapPin className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          {editing ? (
            <Input
              autoFocus
              aria-label="Address"
              value={address}
              placeholder="12 Main St"
              onChange={(e) => {
                typed.current = true;
                setAddress(e.target.value);
              }}
              onKeyDown={(e) => e.key === "Enter" && setEditing(false)}
              onBlur={() => setEditing(false)}
              className="h-8"
            />
          ) : (
            <button type="button" onClick={() => setEditing(true)} className="group flex max-w-full items-center gap-1.5 text-left" aria-label={`Address: ${address || "none yet"}. Edit`}>
              <span className={cn("truncate text-[15px] font-semibold", !address && "text-muted-foreground")} aria-live="polite">
                {address || (finding ? "Finding the address…" : "New door")}
              </span>
              <Pencil className="size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100" aria-hidden />
            </button>
          )}
          <p className="mt-0.5 text-[12px] text-muted-foreground">{snapped ? "Pinned on the house. Drag the pin if it's off." : "Drag the pin or tap the map to move it."}</p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>

      {asking ? (
        <RevisitForm
          tz={tz}
          me={me}
          members={perms.manage ? members : []}
          initial={null}
          title="When should someone come back?"
          saveLabel="Save door"
          pending={pending}
          onCancel={() => setAsking(null)}
          onSkip={() => save(choices.find((c) => c.id === asking)!)}
          onSave={(rv) => save(choices.find((c) => c.id === asking)!, rv)}
        />
      ) : (
        <div>
          <p className="mb-2 text-[12.5px] font-medium text-muted-foreground">What happened? One tap saves it.</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="What happened at this door">
            {choices.map((s, i) => (
              <button
                key={s.id}
                type="button"
                disabled={pending}
                onClick={() => tap(s)}
                className="flex h-12 items-center gap-2.5 rounded-lg border border-border bg-surface px-3 text-left text-[14px] font-medium shadow-sm transition-[transform,background-color] hover:bg-surface-2 active:scale-[0.97] disabled:opacity-50"
              >
                <StatusMark s={s} />
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
                {i < 9 && <kbd aria-hidden className="hidden rounded border border-border px-1 text-[10.5px] text-subtle-foreground [@media(hover:hover)]:inline">{i + 1}</kbd>}
              </button>
            ))}
          </div>
        </div>
      )}

      {noteOpen || note ? (
        <Textarea autoFocus={noteOpen && !note} aria-label="Note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Big house, gutters overflowing…" />
      ) : (
        !asking && (
          <button type="button" onClick={() => setNoteOpen(true)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:underline">
            <Plus className="size-3.5" aria-hidden /> Add a note first
          </button>
        )
      )}
    </div>
  );
}

function DoorPanel({
  sel,
  statuses,
  statusById,
  perms,
  me,
  members,
  tz,
  onClose,
  onSaved,
}: {
  sel: NonNullable<Selection>;
  statuses: Status[];
  statusById: Map<string, Status>;
  perms: Props["perms"];
  me: string;
  members: Props["members"];
  tz: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  // "come back" picked: ask when before saving. "edit": change the date on a door that already has one.
  const [asking, setAsking] = useState<{ mode: "visit"; statusId: string } | { mode: "edit" } | null>(null);
  const [pending, start] = useTransition();
  const [note, setNote] = useState(sel.kind === "pin" ? (sel.pin.note ?? "") : "");
  const [address, setAddress] = useState(sel.kind === "pin" ? (sel.pin.address ?? "") : "");
  const [history, setHistory] = useState<Awaited<ReturnType<typeof historyAction>> | null>(null);
  const [leadOpen, setLeadOpen] = useState(false);
  const pinId = sel.kind === "pin" ? sel.pin.id : null;
  const visits = sel.kind === "pin" ? sel.pin.visits : 0;
  useEffect(() => {
    if (pinId) void historyAction(pinId).then(setHistory);
  }, [pinId, visits]);
  const pick = (statusId: string, revisit: RevisitInput = null) =>
    start(async () => {
      const pos = await getPosition();
      const r =
        sel.kind === "new"
          ? await dropPinAction({ lat: sel.lat, lng: sel.lng, statusId, address: address || undefined, note: note || undefined, revisit })
          : await logVisitAction({ pinId: sel.pin.id, statusId, note: note || undefined, lat: pos?.coords.latitude, lng: pos?.coords.longitude, revisit });
      if (r.ok) {
        setAsking(null);
        toast.success(revisit ? `Saved. ${remindText(revisit, tz)}` : r.message);
        onSaved();
        if (sel.kind === "new") onClose();
      } else toast.error(r.message);
    });
  const cur = sel.kind === "pin" && sel.pin.statusId ? statusById.get(sel.pin.statusId) : undefined;
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">{sel.kind === "new" ? "New door" : (sel.pin.address ?? "Door")}</p>
          {sel.kind === "pin" && (
            <>
              <p className="text-[12.5px] text-muted-foreground">
                {cur && <Badge style={{ background: cur.color, color: "#fff" }}>{cur.label}</Badge>} {sel.pin.visits} visit{sel.pin.visits === 1 ? "" : "s"}
              </p>
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <KnockPill state={knockState(sel.pin.lastVisitedAt)} /> {restLine(sel.pin.lastVisitedAt)}
              </p>
            </>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      {sel.kind === "pin" && sel.pin.revisitAt && asking?.mode !== "edit" && (
        <RevisitBanner
          pin={sel.pin}
          tz={tz}
          me={me}
          canChange={sel.pin.revisitBy === me || perms.manage}
          pending={pending}
          onChange={() => setAsking({ mode: "edit" })}
          onClear={() => start(async () => {
            const r = await setRevisitAction(sel.pin.id, null);
            if (r.ok) {
              toast.success(r.message);
              onSaved();
            } else toast.error(r.message);
          })}
        />
      )}
      <Field label="Address" htmlFor="door-address">
        <div className="flex gap-1.5">
          <Input
            id="door-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="12 Main St"
          />
          {sel.kind === "pin" && address !== (sel.pin.address ?? "") && (
            <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => (await updatePinAction({ pinId: sel.pin.id, address, note }), onSaved()))}>
              Save
            </Button>
          )}
        </div>
      </Field>
      <Field label="Note" htmlFor="door-note">
        <Textarea id="door-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Big house, gutters overflowing…" />
      </Field>
      {asking ? (
        <RevisitForm
          tz={tz}
          me={me}
          members={perms.manage ? members : []}
          initial={asking.mode === "edit" && sel.kind === "pin" ? sel.pin : null}
          title={asking.mode === "edit" ? "Change the come-back" : "When should someone come back?"}
          saveLabel={asking.mode === "edit" ? "Save come-back" : "Save door"}
          pending={pending}
          onCancel={() => setAsking(null)}
          onSkip={asking.mode === "visit" ? () => pick(asking.statusId) : undefined}
          onSave={(rv) => {
            if (asking.mode === "visit") return pick(asking.statusId, rv);
            if (sel.kind !== "pin") return;
            start(async () => {
              const r = await setRevisitAction(sel.pin.id, rv);
              if (r.ok) {
                setAsking(null);
                toast.success(`Saved. ${remindText(rv!, tz)}`);
                onSaved();
              } else toast.error(r.message);
            });
          }}
        />
      ) : (
        <div>
          <p className="mb-1.5 text-[12.5px] font-medium text-muted-foreground">{sel.kind === "new" ? "What happened?" : "Log a visit"}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {statuses.filter((s) => !SYSTEM_CANVASS_STATUSES.includes(s.key)).map((s) => (
              <Button key={s.id} variant="secondary" size="sm" disabled={pending} onClick={() => (s.key === "come_back" ? setAsking({ mode: "visit", statusId: s.id }) : pick(s.id))} className="justify-start">
                <span className="size-2.5 rounded-full" style={{ background: s.color }} /> {s.label}
              </Button>
            ))}
          </div>
          {sel.kind === "pin" && !sel.pin.revisitAt && (
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:underline" onClick={() => setAsking({ mode: "edit" })}>
              <CalendarClock className="size-3.5" /> Plan a come-back without logging a visit
            </button>
          )}
        </div>
      )}
      {sel.kind === "pin" && (
        <>
          {sel.pin.leadId ? (
            <Link href={`/leads/${sel.pin.leadId}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Open lead
            </Link>
          ) : (
            perms.createLead &&
            (leadOpen ? (
              <LeadForm pinId={sel.pin.id} note={note} onDone={() => (setLeadOpen(false), onSaved())} />
            ) : (
              <Button size="sm" onClick={() => setLeadOpen(true)}>
                <UserPlus /> Create lead
              </Button>
            ))
          )}
          <div>
            <p className="mb-1 text-[12.5px] font-medium text-muted-foreground">History</p>
            <ul className="space-y-1 text-[12.5px]">
              {(history ?? []).map((h) => (
                <li key={h.id} className="flex gap-2">
                  <span className="mt-1 size-2 shrink-0 rounded-full" style={{ background: h.color }} />
                  <span>
                    <span className="font-medium">{h.status}</span> · {h.name} · {new Date(h.at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                    {h.note && <span className="block text-muted-foreground">{h.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {(sel.pin.createdBy === me || perms.manage) && (
            <Button
              size="sm"
              variant="ghost"
              className="text-danger"
              onClick={() => {
                if (confirm("Remove this door and its history?")) start(async () => (await deletePinAction(sel.pin.id), onClose(), onSaved()));
              }}
            >
              <Trash2 /> Remove door
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function remindText(rv: NonNullable<RevisitInput>, tz: string) {
  const at = new Date(rv.at);
  const when = rv.remind === "morning" ? "that morning" : "the day before";
  return `Reminder goes out ${when} (${at.toLocaleDateString("en-CA", { timeZone: tz, weekday: "short", month: "short", day: "numeric" })}).`;
}

function RevisitBanner({ pin, tz, me, canChange, pending, onChange, onClear }: { pin: Pin; tz: string; me: string; canChange: boolean; pending: boolean; onChange: () => void; onClear: () => void }) {
  const w = whenLabel(pin.revisitAt!, tz);
  const who = pin.revisitBy === me ? "You" : (pin.revisitName ?? "Someone");
  return (
    <div className={cn("flex items-start gap-3 rounded-lg border px-3 py-2.5", w.tone === "late" ? "border-danger/40 bg-danger/5" : "border-warning/50 bg-warning-soft")}>
      <CalendarClock className={cn("mt-0.5 size-4.5 shrink-0", w.tone === "late" ? "text-danger" : "text-warning")} aria-hidden />
      <div className="min-w-0 flex-1 text-[13px]">
        <p className="font-semibold">Come back {w.label.replace(/^(Today|Tomorrow)/, (m) => m.toLowerCase())}</p>
        <p className="text-muted-foreground">
          {who} · reminder {pin.revisitRemind === "morning" ? "that morning" : "the day before"}
        </p>
        {canChange && (
          <div className="mt-1.5 flex gap-3 text-[12.5px] font-medium">
            <button type="button" className="text-primary hover:underline" onClick={onChange} disabled={pending}>
              Change
            </button>
            <button type="button" className="text-muted-foreground hover:underline" onClick={onClear} disabled={pending}>
              Clear
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function RevisitForm({
  tz,
  me,
  members,
  initial,
  title,
  saveLabel,
  pending,
  onSave,
  onCancel,
  onSkip,
}: {
  tz: string;
  me: string;
  members: Props["members"];
  initial: Pin | null;
  title: string;
  saveLabel: string;
  pending: boolean;
  onSave: (rv: RevisitInput) => void;
  onCancel: () => void;
  onSkip?: () => void;
}) {
  const [now] = useState(() => Date.now());
  const start = initial?.revisitAt ? new Date(initial.revisitAt) : new Date(now + 86_400_000);
  const [date, setDate] = useState(dayKey(start, tz));
  const [time, setTime] = useState(initial?.revisitAt ? start.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }) : "17:00");
  const [who, setWho] = useState(initial?.revisitBy ?? me);
  const [remind, setRemind] = useState<"day_before" | "morning">(initial?.revisitRemind === "morning" ? "morning" : "day_before");
  const quick = [
    ["Tomorrow", 1],
    ["In 3 days", 3],
    ["Next week", 7],
  ] as const;
  const save = () => {
    const [y, m, d] = date.split("-").map(Number);
    const [h, mi] = time.split(":").map(Number);
    if (!y || !m || !d) return toast.error("Pick a date.");
    const at = new Date(new TZDate(y, m - 1, d, h || 0, mi || 0, tz).getTime());
    if (at.getTime() < Date.now() - 60_000) return toast.error("That time has already passed.");
    onSave({ at: at.toISOString(), userId: who, remind });
  };
  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface-2/50 p-3">
      <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
        <CalendarClock className="size-4 text-warning" aria-hidden /> {title}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {quick.map(([label, days]) => {
          const k = dayKey(new Date(now + days * 86_400_000), tz);
          return (
            <button key={label} type="button" onClick={() => setDate(k)} className={cn("rounded-full border px-2.5 py-1 text-[12px]", date === k ? "border-primary bg-primary-soft font-medium text-primary" : "border-border bg-surface")}>
              {label}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-[1fr_7.5rem] gap-2">
        <Field label="Day" htmlFor="rv-date">
          <Input id="rv-date" type="date" value={date} min={dayKey(new Date(now), tz)} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Time" htmlFor="rv-time">
          <Input id="rv-time" type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      {members.length > 0 && (
        <Field label="Who goes back" htmlFor="rv-who">
          <Select id="rv-who" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value={me}>Me</option>
            {members
              .filter((m) => m.userId !== me)
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
          </Select>
        </Field>
      )}
      <div>
        <p className="mb-1 text-[12.5px] font-medium">
          <BellRing className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
          Remind {who === me ? "me" : "them"}
        </p>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1" role="radiogroup" aria-label="When to remind">
          {(
            [
              ["day_before", "The day before"],
              ["morning", "That morning"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={remind === k} onClick={() => setRemind(k)} className={cn("rounded-md px-2 py-1.5 text-[12.5px]", remind === k ? "bg-surface font-medium shadow-sm" : "text-muted-foreground")}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" loading={pending} onClick={save}>
          {saveLabel}
        </Button>
        {onSkip && (
          <Button size="sm" variant="secondary" disabled={pending} onClick={onSkip}>
            No date
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ComeBacks({ pins, tz, me, statusById, onPick }: { pins: Pin[]; tz: string; me: string; statusById: Map<string, Status>; onPick: (p: Pin) => void }) {
  if (!pins.length) return null;
  return (
    <div className="text-foreground">
      <p className="mb-1.5 flex items-center gap-1.5 font-medium">
        <CalendarClock className="size-4 text-warning" aria-hidden /> Coming back to
      </p>
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {pins.slice(0, 12).map((pin) => {
          const w = whenLabel(pin.revisitAt!, tz);
          const s = pin.statusId ? statusById.get(pin.statusId) : undefined;
          return (
            <li key={pin.id}>
              <button type="button" onClick={() => onPick(pin)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-surface-2">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: s?.color ?? "#64748b" }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{pin.address ?? "Door"}</span>
                  <span className="block text-[12px] text-muted-foreground">{pin.revisitBy === me ? "You" : (pin.revisitName ?? "Someone")}</span>
                </span>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium", w.tone === "late" ? "bg-danger/10 text-danger" : w.tone === "today" ? "bg-warning-soft text-foreground" : "bg-surface-2 text-muted-foreground")}>{w.short}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LeadForm({ pinId, note, onDone }: { pinId: string; note: string; onDone: () => void }) {
  const [pending, start] = useTransition();
  const [v, setV] = useState({ firstName: "", lastName: "", phone: "", email: "" });
  return (
    <Card>
      <CardBody className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <Input aria-label="First name" placeholder="First name" value={v.firstName} onChange={(e) => setV({ ...v, firstName: e.target.value })} />
          <Input aria-label="Last name" placeholder="Last name" value={v.lastName} onChange={(e) => setV({ ...v, lastName: e.target.value })} />
        </div>
        <Input aria-label="Phone" placeholder="Phone" inputMode="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
        <Input aria-label="Email" placeholder="Email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
        <Button
          size="sm"
          loading={pending}
          onClick={() =>
            start(async () => {
              const r = await leadFromPinAction({ pinId, ...v, note });
              if (r.ok) {
                toast.success("Lead created");
                onDone();
              } else toast.error(r.message);
            })
          }
        >
          Save lead
        </Button>
      </CardBody>
    </Card>
  );
}

function Leaderboard({ board }: { board: Props["board"] }) {
  return (
    <div>
      <div className="flex gap-1 p-3">
        {(["today", "week", "month"] as const).map((k) => (
          <Link key={k} href={`/canvassing?board=${k}`} className={cn("rounded-md px-2.5 py-1 text-[13px]", board.period === k ? "bg-primary-soft font-medium text-primary" : "text-muted-foreground hover:bg-surface-2")}>
            {k === "today" ? "Today" : k === "week" ? "This week" : "This month"}
          </Link>
        ))}
      </div>
      {board.rows.length === 0 ? (
        <p className="p-4 text-[13.5px] text-muted-foreground">No doors knocked yet.</p>
      ) : (
        <Card className="m-3">
          <CardHeader title="Leaderboard" />
          <Table>
            <THead>
              <TR>
                <TH>#</TH>
                <TH>Rep</TH>
                <TH className="text-right">Doors</TH>
                <TH className="text-right">Talks</TH>
                <TH className="text-right">Leads</TH>
                <TH className="text-right">Sales</TH>
              </TR>
            </THead>
            <TBody>
              {board.rows.map((r, i) => (
                <TR key={r.userId}>
                  <TD>{i + 1}</TD>
                  <TD className="font-medium">{r.name}</TD>
                  <TD className="text-right tabular">{r.doors}</TD>
                  <TD className="text-right tabular">{r.contacts}</TD>
                  <TD className="text-right tabular">{r.leads}</TD>
                  <TD className="text-right tabular font-semibold">{r.sales}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

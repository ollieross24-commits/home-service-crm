"use client";
import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CircleMarker, LayerGroup, Map as LMap } from "leaflet";
import { Crosshair, Hexagon, LocateFixed, MapPin, Radio, Trash2, Trophy, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { deletePinAction, deleteTerritoryAction, dropPinAction, historyAction, leadFromPinAction, logVisitAction, saveTerritoryAction, shareLocationAction, stopSharingAction, updatePinAction } from "./actions";

type Status = { id: string; key: string; label: string; color: string };
type Pin = { id: string; lat: number; lng: number; address: string | null; statusId: string | null; note: string | null; visits: number; lastVisitedAt: string | null; leadId: string | null; createdBy: string | null };
type Territory = { id: string; name: string; color: string; polygon: [number, number][]; assignedTo: string | null; assigneeName: string | null };
type Props = {
  me: string;
  perms: { manage: boolean; createLead: boolean; seeTeam: boolean };
  statuses: Status[];
  pins: Pin[];
  territories: Territory[];
  team: { userId: string; name: string; lat: number; lng: number; at: string }[];
  board: { period: string; rows: { userId: string; name: string; doors: number; contacts: number; sales: number; leads: number }[] };
  members: { userId: string; name: string }[];
};

const PEI: [number, number] = [46.25, -63.13];
type Selection = { kind: "pin"; pin: Pin } | { kind: "new"; lat: number; lng: number } | null;

function getPosition(): Promise<GeolocationPosition | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((r) => navigator.geolocation.getCurrentPosition(r, () => r(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }));
}

export function CanvassView(p: Props) {
  const router = useRouter();
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layers = useRef<{ pins: LayerGroup; terr: LayerGroup; team: LayerGroup; draw: LayerGroup } | null>(null);
  const L = useRef<typeof import("leaflet") | null>(null);
  const [ready, setReady] = useState(false);
  const [sel, setSel] = useState<Selection>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [drawing, setDrawing] = useState<[number, number][] | null>(null);
  const [sharing, setSharing] = useState(false);
  const [tab, setTab] = useState<"door" | "board">("door");
  const statusById = useMemo(() => new Map(p.statuses.map((s) => [s.id, s])), [p.statuses]);
  // Keep the open door in sync with fresh data after each save.
  const current: Selection = sel?.kind === "pin" ? (() => {
    const fresh = p.pins.find((x) => x.id === sel.pin.id);
    return fresh ? { kind: "pin", pin: fresh } : null;
  })() : sel;
  const drawingRef = useRef(drawing);
  useEffect(() => {
    drawingRef.current = drawing;
  }, [drawing]);

  // create the map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const leaflet = (await import("leaflet")).default;
      if (cancelled || !mapEl.current || map.current) return;
      L.current = leaflet;
      const m = leaflet.map(mapEl.current, { zoomControl: true }).setView(PEI, 12);
      leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(m);
      layers.current = { terr: leaflet.layerGroup().addTo(m), pins: leaflet.layerGroup().addTo(m), team: leaflet.layerGroup().addTo(m), draw: leaflet.layerGroup().addTo(m) };
      m.on("click", (e) => {
        if (drawingRef.current) setDrawing([...drawingRef.current, [e.latlng.lat, e.latlng.lng]]);
        else {
          setSel({ kind: "new", lat: e.latlng.lat, lng: e.latlng.lng });
          setTab("door");
        }
      });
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
    if (p.pins.length) map.current.fitBounds(L.current.latLngBounds(p.pins.map((x) => [x.lat, x.lng])).pad(0.2), { maxZoom: 17 });
  }, [ready, p.pins]);

  // draw pins
  useEffect(() => {
    const lg = layers.current?.pins;
    if (!ready || !lg || !L.current) return;
    lg.clearLayers();
    for (const pin of p.pins) {
      if (pin.statusId && hidden.has(pin.statusId)) continue;
      const s = pin.statusId ? statusById.get(pin.statusId) : undefined;
      const mk: CircleMarker = L.current.circleMarker([pin.lat, pin.lng], { radius: 8, color: "#fff", weight: 2, fillColor: s?.color ?? "#64748b", fillOpacity: 0.95 });
      mk.bindTooltip(`${pin.address ?? "Door"} · ${s?.label ?? ""}`);
      mk.on("click", (e) => {
        L.current!.DomEvent.stopPropagation(e);
        setSel({ kind: "pin", pin });
        setTab("door");
      });
      mk.addTo(lg);
    }
  }, [ready, p.pins, hidden, statusById]);

  // territories + team + drawing
  useEffect(() => {
    const ls = layers.current;
    if (!ready || !ls || !L.current) return;
    ls.terr.clearLayers();
    for (const t of p.territories) L.current.polygon(t.polygon, { color: t.color, weight: 2, fillOpacity: 0.08 }).bindTooltip(`${t.name}${t.assigneeName ? ` · ${t.assigneeName}` : ""}`).addTo(ls.terr);
    ls.team.clearLayers();
    for (const m of p.team) L.current.marker([m.lat, m.lng], { icon: L.current.divIcon({ className: "", html: `<div style="background:#0f766e;color:#fff;border-radius:999px;padding:2px 8px;font:600 11px system-ui;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.3)">${m.name.replace(/[<>&]/g, "")}</div>` }) }).addTo(ls.team);
    ls.draw.clearLayers();
    if (drawing?.length) L.current.polyline(drawing, { color: "#0ea5e9", dashArray: "4 4" }).addTo(ls.draw);
  }, [ready, p.territories, p.team, drawing]);

  // share location every minute while the page is open (stops when you leave)
  useEffect(() => {
    if (!sharing) return;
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
  }, [sharing]);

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
    <div className="-mx-4 -my-5 flex h-[calc(100dvh-56px)] flex-col sm:-mx-6 lg:-mx-8 lg:flex-row">
      <div className="relative min-h-[45vh] flex-1">
        <div ref={mapEl} className="absolute inset-0 z-0" aria-label="Canvassing map" role="application" />
        <div className="absolute left-3 top-3 z-[500] flex flex-wrap gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => void locate()}>
            <LocateFixed /> Me
          </Button>
          <Button
            size="sm"
            onClick={async () => {
              const pos = await locate();
              if (pos) {
                setSel({ kind: "new", lat: pos.coords.latitude, lng: pos.coords.longitude });
                setTab("door");
              }
            }}
          >
            <Crosshair /> Door here
          </Button>
          <Button size="sm" variant={sharing ? "primary" : "secondary"} onClick={() => setSharing((s) => !s)} aria-pressed={sharing}>
            <Radio /> {sharing ? "Sharing location" : "Share location"}
          </Button>
          {p.perms.manage &&
            (drawing ? (
              <Button size="sm" variant="secondary" onClick={() => setDrawing(null)}>
                <X /> Cancel drawing
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => (setDrawing([]), toast("Tap the map to outline the territory, then press Finish."))}>
                <Hexagon /> Territory
              </Button>
            ))}
        </div>
        <div className="absolute bottom-3 left-3 right-3 z-[500] flex flex-wrap gap-1">
          {p.statuses.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={!hidden.has(s.id)}
              onClick={() => setHidden((h) => (h.has(s.id) ? new Set([...h].filter((x) => x !== s.id)) : new Set([...h, s.id])))}
              className={cn("flex items-center gap-1 rounded-full border border-border bg-surface/95 px-2 py-0.5 text-[11.5px] shadow-sm", hidden.has(s.id) && "opacity-40")}
            >
              <span className="size-2.5 rounded-full" style={{ background: s.color }} /> {s.label}
            </button>
          ))}
        </div>
      </div>
      <aside className="max-h-[55vh] w-full overflow-y-auto border-t border-border bg-surface lg:max-h-none lg:w-96 lg:border-l lg:border-t-0">
        <div className="flex border-b border-border">
          <button type="button" className={cn("flex-1 px-3 py-2.5 text-[13.5px]", tab === "door" ? "border-b-2 border-primary font-medium" : "text-muted-foreground")} onClick={() => setTab("door")}>
            <MapPin className="mr-1 inline size-4" /> Door
          </button>
          <button type="button" className={cn("flex-1 px-3 py-2.5 text-[13.5px]", tab === "board" ? "border-b-2 border-primary font-medium" : "text-muted-foreground")} onClick={() => setTab("board")}>
            <Trophy className="mr-1 inline size-4" /> Leaderboard
          </button>
        </div>
        {drawing && <TerritoryForm points={drawing} members={p.members} onDone={() => (setDrawing(null), router.refresh())} />}
        {tab === "board" ? (
          <Leaderboard board={p.board} />
        ) : current ? (
          <DoorPanel key={current.kind === "pin" ? current.pin.id : `${current.lat},${current.lng}`} sel={current} statuses={p.statuses} statusById={statusById} perms={p.perms} me={p.me} onClose={() => setSel(null)} onSaved={() => router.refresh()} />
        ) : (
          <div className="space-y-3 p-4 text-[13.5px] text-muted-foreground">
            <p>Tap a door on the map, or press “Door here” to log the house you&apos;re standing at.</p>
            <p>{p.pins.length} doors on the map.</p>
            {p.territories.length > 0 && (
              <div>
                <p className="mb-1 font-medium text-foreground">Territories</p>
                <ul className="space-y-1">
                  {p.territories.map((t) => (
                    <li key={t.id} className="flex items-center gap-2">
                      <span className="size-2.5 rounded-sm" style={{ background: t.color }} />
                      <span className="flex-1">
                        {t.name}
                        {t.assigneeName ? ` · ${t.assigneeName}` : ""}
                      </span>
                      {p.perms.manage && (
                        <button type="button" aria-label={`Delete ${t.name}`} onClick={async () => (await deleteTerritoryAction(t.id), router.refresh())}>
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {p.perms.seeTeam && <p>{p.team.length ? `${p.team.length} teammate(s) sharing location now.` : "Nobody else is sharing their location right now."}</p>}
          </div>
        )}
      </aside>
    </div>
  );
}

function DoorPanel({ sel, statuses, statusById, perms, me, onClose, onSaved }: { sel: NonNullable<Selection>; statuses: Status[]; statusById: Map<string, Status>; perms: Props["perms"]; me: string; onClose: () => void; onSaved: () => void }) {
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
  const pick = (statusId: string) =>
    start(async () => {
      const pos = await getPosition();
      const r =
        sel.kind === "new"
          ? await dropPinAction({ lat: sel.lat, lng: sel.lng, statusId, address: address || undefined, note: note || undefined })
          : await logVisitAction({ pinId: sel.pin.id, statusId, note: note || undefined, lat: pos?.coords.latitude, lng: pos?.coords.longitude });
      if (r.ok) {
        toast.success(r.message);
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
            <p className="text-[12.5px] text-muted-foreground">
              {cur && <Badge style={{ background: cur.color, color: "#fff" }}>{cur.label}</Badge>} {sel.pin.visits} visit{sel.pin.visits === 1 ? "" : "s"}
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <Field label="Address" htmlFor="door-address">
        <div className="flex gap-1.5">
          <Input id="door-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="12 Main St" />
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
      <div>
        <p className="mb-1.5 text-[12.5px] font-medium text-muted-foreground">{sel.kind === "new" ? "What happened?" : "Log a visit"}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {statuses.map((s) => (
            <Button key={s.id} variant="secondary" size="sm" disabled={pending} onClick={() => pick(s.id)} className="justify-start">
              <span className="size-2.5 rounded-full" style={{ background: s.color }} /> {s.label}
            </Button>
          ))}
        </div>
      </div>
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

function TerritoryForm({ points, members, onDone }: { points: [number, number][]; members: { userId: string; name: string }[]; onDone: () => void }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [color, setColor] = useState("#0ea5e9");
  return (
    <div className="space-y-2 border-b border-border bg-primary-soft/40 p-4">
      <p className="text-[13.5px] font-medium">New territory · {points.length} point{points.length === 1 ? "" : "s"}</p>
      <Input aria-label="Territory name" placeholder="Name, e.g. Stratford east" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="flex gap-2">
        <Select aria-label="Assign to" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className="flex-1">
          <option value="">Unassigned</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </Select>
        <input type="color" aria-label="Colour" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 rounded-md border border-border" />
      </div>
      <Button
        size="sm"
        disabled={points.length < 3 || !name.trim()}
        loading={pending}
        onClick={() =>
          start(async () => {
            const r = await saveTerritoryAction({ name, color, polygon: points, assignedTo: assignedTo || null });
            if (r.ok) {
              toast.success("Territory saved");
              onDone();
            } else toast.error(r.message);
          })
        }
      >
        Finish
      </Button>
    </div>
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

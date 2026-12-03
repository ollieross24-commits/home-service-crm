"use client";
import { useEffect, useState, useTransition } from "react";
import { CheckCheck, Eye, MapPinned, MessageSquareText, Pencil, Play, Square, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import { KNOCK_STATE, knockDates, knockState, type KnockState } from "@/lib/canvass";
import type { SessionStats } from "@/server/domain/canvassing";
import { areaAudienceAction, deleteTerritoryAction, markWorkedAction, saveTerritoryAction, startKnockingAction, stopKnockingAction, textAreaAction } from "./actions";

export type Territory = { id: string; name: string; color: string; polygon: [number, number][]; assignedTo: string | null; assigneeName: string | null; lastWorkedAt: string | null };

function getPosition(): Promise<GeolocationPosition | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((r) => navigator.geolocation.getCurrentPosition(r, () => r(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }));
}

/** Re-renders every second while mounted. */
export function useNow(on = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const hoursLabel = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} hr${min >= 120 ? "s" : ""}${min % 60 ? ` ${min % 60} min` : ""}` : `${Math.max(1, Math.round(min))} min`);
/** Per hour, once there's enough time on the clock for it to mean something. */
const perHour = (n: number, ms: number) => (ms < 5 * 60_000 ? "–" : (n / (ms / 3_600_000)).toFixed(1));
const shortDate = (d: Date | string) => new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
const ago = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};

export function KnockPill({ state, className }: { state: KnockState; className?: string }) {
  const k = KNOCK_STATE[state];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-white", className)} style={{ background: k.color }}>
      {k.label}
    </span>
  );
}

/** "Don't knock until Feb 26" style line for a door or an area. */
export function restLine(last: string | null) {
  if (!last) return "Never knocked. Good to go.";
  const state = knockState(last);
  const { almost, ready } = knockDates(last);
  if (state === "rest") return `Knocked ${ago(last)}. Leave it until ${shortDate(almost)}.`;
  if (state === "almost") return `Knocked ${ago(last)}. Fine from ${shortDate(ready)}; ok sooner if you're passing.`;
  return `Knocked ${ago(last)}. Good to knock again.`;
}

// ---------- Start knocking ----------

const LENGTHS: [string, number | null][] = [
  ["1 hr", 60],
  ["2 hrs", 120],
  ["3 hrs", 180],
  ["4 hrs", 240],
  ["No set end", null],
];

export function StartKnockingDialog({ open, onOpenChange, onStarted }: { open: boolean; onOpenChange: (o: boolean) => void; onStarted: () => void }) {
  const [planned, setPlanned] = useState<number | null>(120);
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" title="Start knocking" description="Your time, streets and doors are logged until you stop. Your location is shared with the office while you knock.">
        <DialogBody>
          <p className="text-[13px] font-medium">How long are you out?</p>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Session length">
            {LENGTHS.map(([label, min]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={planned === min}
                onClick={() => setPlanned(min)}
                className={cn("h-10 rounded-lg border text-[13.5px] font-medium", min === null && "col-span-2", planned === min ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface hover:bg-surface-2")}
              >
                {label}
              </button>
            ))}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={pending}
            onClick={() =>
              start(async () => {
                const pos = await getPosition();
                const r = await startKnockingAction({ plannedMinutes: planned, lat: pos?.coords.latitude ?? null, lng: pos?.coords.longitude ?? null });
                if (!r.ok) return void toast.error(r.message);
                navigator.vibrate?.(15);
                toast.success(pos ? "Knocking. Every door you log counts." : "Knocking. Turn on location so your streets are logged.");
                onOpenChange(false);
                onStarted();
              })
            }
          >
            <Play /> Start
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- The running session ----------

/** The chip in the corner of the map while you knock. Tap it for the full numbers. */
export function SessionChip({ s, onOpen }: { s: SessionStats; onOpen: () => void }) {
  const now = useNow();
  const ms = now - new Date(s.startedAt).getTime();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Knocking session, ${s.doors} doors. Open session`}
      className="flex items-center gap-3 rounded-xl border border-border bg-surface/95 px-3 py-2 text-left shadow-lg backdrop-blur transition-transform active:scale-[0.97]"
    >
      <span className="relative flex size-2.5">
        <span className="absolute inset-0 animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none" />
        <span className="relative size-2.5 rounded-full bg-success" />
      </span>
      <span>
        <span suppressHydrationWarning className="block font-mono text-[15px] font-semibold leading-tight tabular">{clock(ms)}</span>
        <span suppressHydrationWarning className="block text-[11.5px] text-muted-foreground tabular">
          {s.doors} door{s.doors === 1 ? "" : "s"} · {perHour(s.doors, ms)}/hr
        </span>
      </span>
    </button>
  );
}

export function SessionDialog({ s, currency, open, onOpenChange, onStopped }: { s: SessionStats; currency: string; open: boolean; onOpenChange: (o: boolean) => void; onStopped: () => void }) {
  const now = useNow(open);
  const [pending, start] = useTransition();
  const ms = now - new Date(s.startedAt).getTime();
  const left = s.plannedMinutes ? s.plannedMinutes * 60_000 - ms : null;
  const stat = (label: string, value: string | number, sub?: string) => (
    <div className="rounded-lg bg-surface-2 px-3 py-2.5">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="text-[20px] font-semibold leading-tight tabular">{value}</p>
      {sub && <p className="text-[11.5px] text-muted-foreground tabular">{sub}</p>}
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" title="Knocking session" description={s.territory ? `In ${s.territory}` : undefined}>
        <DialogBody>
          <div className="text-center">
            <p className="font-mono text-[44px] font-semibold leading-none tracking-tight tabular" aria-label="Time knocking">
              {clock(ms)}
            </p>
            <p className={cn("mt-1.5 text-[13px]", left !== null && left < 0 ? "font-medium text-warning" : "text-muted-foreground")}>
              {left === null ? "No set end" : left > 0 ? `${hoursLabel(Math.ceil(left / 60_000))} left` : `${hoursLabel(Math.ceil(-left / 60_000))} over your plan`}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {stat("Doors", s.doors, `${perHour(s.doors, ms)} an hour`)}
            {stat("Talks", s.talks, `${perHour(s.talks, ms)} an hour`)}
            {stat("Sales", s.sales, `${perHour(s.sales, ms)} an hour`)}
            {stat("Revenue", formatMoney(s.revenueCents, currency), "quoted while out")}
          </div>
          <div className="space-y-1 text-[13px]">
            <p>
              <span className="text-muted-foreground">On </span>
              <span className="font-medium">{s.street ?? "no street yet. Log a door to start"}</span>
            </p>
            {s.streets.length > 1 && <p className="text-muted-foreground">Also worked: {s.streets.filter((x) => x !== s.street).join(", ")}</p>}
            <p className="text-muted-foreground">Started {new Date(s.startedAt).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })}</p>
          </div>
        </DialogBody>
        <DialogFooter className="grid grid-cols-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Keep knocking
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() =>
              start(async () => {
                const pos = await getPosition();
                const r = await stopKnockingAction({ lat: pos?.coords.latitude ?? null, lng: pos?.coords.longitude ?? null });
                if (!r.ok) return void toast.error(r.message);
                toast.success(`Session saved: ${s.doors} doors in ${hoursLabel(ms / 60_000)}.`);
                onOpenChange(false);
                onStopped();
              })
            }
          >
            <Square /> Stop
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SessionsList({ sessions, me, manage }: { sessions: SessionStats[]; me: string; manage: boolean }) {
  if (!sessions.length) return <p className="p-4 text-[13.5px] text-muted-foreground">No knocking sessions yet. Press Start knocking when you head out and your time, streets and doors per hour show up here.</p>;
  return (
    <ul className="divide-y divide-border">
      {sessions.map((s) => {
        const ms = s.minutes * 60_000;
        return (
          <li key={s.id} className="space-y-1.5 px-4 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-[13.5px] font-semibold">
                {manage ? (s.userId === me ? "You" : s.name) : shortDate(s.startedAt)}
                {!s.endedAt && <span className="ml-2 rounded-full bg-success-soft px-1.5 py-0.5 text-[11px] font-medium text-success">Out now</span>}
              </p>
              <p className="text-[12px] text-muted-foreground tabular">
                {manage && `${shortDate(s.startedAt)} · `}
                {new Date(s.startedAt).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })} · {hoursLabel(s.minutes)}
              </p>
            </div>
            <div className="grid grid-cols-4 gap-1 text-center">
              {(
                [
                  ["Doors", s.doors],
                  ["Doors/hr", perHour(s.doors, ms)],
                  ["Talks/hr", perHour(s.talks, ms)],
                  ["Sales/hr", perHour(s.sales, ms)],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="rounded-md bg-surface-2 py-1">
                  <p className="text-[14px] font-semibold tabular">{v}</p>
                  <p className="text-[10.5px] text-muted-foreground">{k}</p>
                </div>
              ))}
            </div>
            {(s.streets.length > 0 || s.territory) && (
              <p className="truncate text-[12px] text-muted-foreground">
                {s.territory && <span className="font-medium text-foreground">{s.territory}</span>}
                {s.territory && s.streets.length > 0 && " · "}
                {s.streets.join(", ")}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Territories ----------

export function TerritoryList({
  territories,
  doorsIn,
  me,
  manage,
  textArea,
  onShow,
  onEdit,
  onText,
  onChanged,
}: {
  territories: Territory[];
  doorsIn: Map<string, { total: number; rest: number }>;
  me: string;
  manage: boolean;
  textArea: boolean;
  onShow: (t: Territory) => void;
  onEdit: (t: Territory) => void;
  onText: (t: Territory) => void;
  onChanged: () => void;
}) {
  const [pending, start] = useTransition();
  if (!territories.length)
    return (
      <p className="p-4 text-[13.5px] text-muted-foreground">
        {manage ? "No territories yet. Press Territory on the map, tap out the area's corners, then give it a name and a rep." : "You don't have a territory yet. Your manager assigns them; they'll show up here and on your map."}
      </p>
    );
  return (
    <ul className="divide-y divide-border">
      {territories.map((t) => {
        const state = knockState(t.lastWorkedAt);
        const d = doorsIn.get(t.id) ?? { total: 0, rest: 0 };
        return (
          <li key={t.id} className="space-y-2 px-4 py-3">
            <div className="flex items-start gap-2.5">
              <span className="mt-1 size-3 shrink-0 rounded-[4px]" style={{ background: KNOCK_STATE[state].color }} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-semibold">
                  {t.name} <KnockPill state={state} />
                </p>
                <p className="text-[12.5px] text-muted-foreground">
                  {t.assignedTo === me ? "Yours" : (t.assigneeName ?? "Unassigned")} · {d.total} door{d.total === 1 ? "" : "s"} logged{d.rest ? `, ${d.rest} resting` : ""}
                </p>
                <p className="text-[12.5px] text-muted-foreground">{restLine(t.lastWorkedAt)}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 [&_button]:h-7 [&_button]:px-2 [&_button]:text-[12.5px]">
              <Button size="sm" variant="secondary" onClick={() => onShow(t)}>
                <Eye /> Show
              </Button>
              {(manage || t.assignedTo === me) && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await markWorkedAction(t.id);
                      if (r.ok) toast.success(`${t.name} marked worked today`);
                      else toast.error(r.message);
                      onChanged();
                    })
                  }
                >
                  <CheckCheck /> Worked today
                </Button>
              )}
              {textArea && (
                <Button size="sm" variant="secondary" onClick={() => onText(t)}>
                  <MessageSquareText /> Text area
                </Button>
              )}
              {manage && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => onEdit(t)} aria-label={`Edit ${t.name}`}>
                    <Pencil /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    aria-label={`Delete ${t.name}`}
                    onClick={() => {
                      if (confirm(`Delete ${t.name}? Doors inside it stay on the map.`))
                        start(async () => {
                          await deleteTerritoryAction(t.id);
                          onChanged();
                        });
                    }}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const SWATCHES = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#475569"];

export function TerritoryForm({ points, members, initial, onDone, onCancel }: { points: [number, number][]; members: { userId: string; name: string }[]; initial?: Territory; onDone: () => void; onCancel: () => void }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState(initial?.name ?? "");
  const [assignedTo, setAssignedTo] = useState(initial?.assignedTo ?? "");
  const [color, setColor] = useState(initial?.color ?? SWATCHES[0]);
  const editing = !!initial;
  return (
    <div className="space-y-3 border-b border-border bg-primary-soft/40 p-4">
      <div className="flex items-center gap-2">
        <MapPinned className="size-4 text-primary" aria-hidden />
        <p className="flex-1 text-[13.5px] font-semibold">{editing ? `Edit ${initial.name}` : points.length < 3 ? `Tap the map to outline the area (${points.length} of 3+ corners)` : `New territory · ${points.length} corners`}</p>
      </div>
      <Input aria-label="Territory name" placeholder="Name, e.g. Stratford east" value={name} onChange={(e) => setName(e.target.value)} />
      <Select aria-label="Assign to" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
        <option value="">Unassigned</option>
        {members.map((m) => (
          <option key={m.userId} value={m.userId}>
            {m.name}
          </option>
        ))}
      </Select>
      <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Colour">
        {SWATCHES.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)} className={cn("size-6 rounded-full ring-offset-2 ring-offset-surface", color === c && "ring-2 ring-foreground")} style={{ background: c }} />
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={points.length < 3 || !name.trim()}
          loading={pending}
          onClick={() =>
            start(async () => {
              const r = await saveTerritoryAction({ id: initial?.id, name, color, polygon: points, assignedTo: assignedTo || null });
              if (r.ok) {
                toast.success(assignedTo && assignedTo !== initial?.assignedTo ? "Territory saved. The rep has been told." : "Territory saved");
                onDone();
              } else toast.error(r.message);
            })
          }
        >
          {editing ? "Save" : "Finish"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

// ---------- Text an area ----------

export function AreaTextPanel({ polygon, label, onDone, onCancel }: { polygon: [number, number][]; label: string | null; onDone: () => void; onCancel: () => void }) {
  const ready = polygon.length >= 3;
  const key = JSON.stringify(polygon);
  const [aud, setAud] = useState<{ key: string; reachable: number; skipped: number; sample: string[] } | { key: string; error: string } | null>(null);
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void areaAudienceAction(polygon).then((r) => {
      if (alive) setAud(r.ok ? { key, reachable: r.reachable, skipped: r.skipped, sample: r.sample } : { key, error: r.message });
    });
    return () => {
      alive = false;
    };
    // key is the polygon's identity
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);
  const current = aud && aud.key === key ? aud : null;
  const n = current && "reachable" in current ? current.reachable : 0;
  return (
    <div className="space-y-3 border-b border-border bg-primary-soft/40 p-4">
      <div className="flex items-center gap-2">
        <MessageSquareText className="size-4 text-primary" aria-hidden />
        <p className="flex-1 text-[13.5px] font-semibold">{label ? `Text everyone in ${label}` : ready ? "Text everyone in this area" : `Tap the map to outline the area (${polygon.length} of 3+ corners)`}</p>
      </div>
      {ready && (
        <p className="flex items-start gap-2 text-[13px]" aria-live="polite">
          <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          {!current ? (
            <span className="text-muted-foreground">Counting who lives here…</span>
          ) : "error" in current ? (
            <span className="text-danger">{current.error}</span>
          ) : (
            <span>
              <span className="font-semibold">{current.reachable}</span> {current.reachable === 1 ? "person" : "people"} can be texted
              {current.skipped > 0 && <span className="text-muted-foreground">. {current.skipped} skipped (no mobile or no consent)</span>}
              {current.sample.length > 0 && <span className="block text-[12px] text-muted-foreground">{current.sample.join(", ")}{current.reachable > current.sample.length ? "…" : ""}</span>}
            </span>
          )}
        </p>
      )}
      <div>
        <Textarea aria-label="Message" rows={3} maxLength={300} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Hi! We're washing windows on your street this Saturday. Reply YES for a free quote." />
        <p className="mt-1 flex justify-between text-[11.5px] text-muted-foreground">
          <span>“Reply STOP to opt out.” is added to the end.</span>
          <span className="tabular">{body.length}/300</span>
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!ready || n === 0 || body.trim().length < 5}
          loading={pending}
          onClick={() => {
            if (!confirm(`Send this text to ${n} ${n === 1 ? "person" : "people"}?`)) return;
            start(async () => {
              const r = await textAreaAction(polygon, body);
              if (!r.ok) return void toast.error(r.message);
              if (r.notSent) toast.warning(`Sent ${r.sent}. ${r.notSent} didn't go${r.why ? `: ${r.why}` : "."}`);
              else toast.success(`Sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}. Replies land in the inbox.`);
              onDone();
            });
          }}
        >
          <MessageSquareText /> {n ? `Send to ${n}` : "Send"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}


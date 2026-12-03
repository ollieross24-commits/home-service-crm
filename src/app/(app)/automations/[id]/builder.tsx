"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type PointerEvent as RPointerEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bell, Check, ClipboardList, Clock, Copy, Mail, MessageSquare, MessageSquareReply, Plus, Send, Trash2, Users, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { renderTemplate } from "@/lib/automation-recipes";
import { GAP_Y, NODE_H, NODE_W, STEP_INFO, STEP_TYPES, TEAM_GROUPS, chain, defaultConfig, durationLabel, flowProblems, stepSummary, type Flow, type SendMessage, type Step, type StepConfig, type StepType } from "@/lib/automation-flow";
import { activateVersionAction, deleteVersionAction, saveAutomationFlowAction, sendTestAction } from "../actions";

type Version = { id: string; name: string; flow: Flow };
type Props = {
  automation: { id: string; name: string; when: string; timing: "before" | "after"; enabled: boolean; hours: number; activeVersionId: string; promotional: boolean; fields: string[] };
  versions: Version[];
  members: { userId: string; name: string }[];
  company: string;
  canManage: boolean;
  warning: string | null;
};

const ICON: Record<StepType, typeof Zap> = { send_message: MessageSquare, notify_admin: Bell, create_task: ClipboardList, notify_team: Users, delay: Clock, wait_reply: MessageSquareReply };
/** Each kind of step gets its own tint so a long chain reads at a glance. */
const TINT: Record<StepType, string> = {
  send_message: "var(--series-1)",
  notify_admin: "var(--series-2)",
  create_task: "var(--series-3)",
  notify_team: "var(--series-7)",
  delay: "var(--series-4)",
  wait_reply: "var(--series-5)",
};
const FIELD_LABEL: Record<string, string> = {
  first_name: "First name",
  company: "Business name",
  job_date: "Job date",
  job_time: "Job time",
  address: "Address",
  job_number: "Job #",
  review_link: "Review link",
  invoice_number: "Invoice #",
  balance: "Balance",
  due_date: "Due date",
  invoice_link: "Invoice link",
  estimate_number: "Estimate #",
  total: "Total",
  estimate_link: "Estimate link",
};
const SAMPLE: Record<string, string> = {
  first_name: "Sam",
  job_date: "Friday, June 6",
  job_time: "9:00 AM",
  address: "12 Queen St, Charlottetown",
  job_number: "1042",
  review_link: "g.page/r/your-business/review",
  invoice_number: "1007",
  balance: "$240.00",
  due_date: "2026-06-01",
  invoice_link: "squall.app/i/…",
  estimate_number: "2015",
  total: "$480.00",
  estimate_link: "squall.app/e/…",
};

const TRIGGER = "trigger";
const PAD = 48;
const snap = (n: number) => Math.round(n / 8) * 8;
const uid = () => `s${Math.random().toString(36).slice(2, 8)}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Sel = { kind: "trigger" } | { kind: "step"; id: string } | { kind: "edge"; from: string } | null;

export function Builder(p: Props) {
  const router = useRouter();
  const [saved, setSaved] = useState<Version[]>(p.versions);
  const [drafts, setDrafts] = useState<Record<string, Version>>({});
  const [currentId, setCurrentId] = useState(p.automation.activeVersionId);
  const [sel, setSel] = useState<Sel>({ kind: "trigger" });
  const [enabled, setEnabled] = useState(p.automation.enabled);
  const [hours, setHours] = useState(String(p.automation.hours));
  const [pending, start] = useTransition();
  const ro = !p.canManage;

  const base = saved.find((v) => v.id === currentId) ?? drafts[currentId];
  const version = drafts[currentId] ?? base;
  const flow = version.flow;
  const dirtyFlow = !saved.some((v) => v.id === currentId) || !same(drafts[currentId], saved.find((v) => v.id === currentId)) && !!drafts[currentId];
  const dirtyTrigger = enabled !== p.automation.enabled || Number(hours) !== p.automation.hours;
  const problems = useMemo(() => flowProblems(flow), [flow]);
  const isNew = !saved.some((v) => v.id === currentId);
  const live = currentId === p.automation.activeVersionId;

  const setFlow = useCallback(
    (f: (fl: Flow) => Flow) => setDrafts((d) => ({ ...d, [currentId]: { ...(d[currentId] ?? version), flow: f((d[currentId] ?? version).flow) } })),
    [currentId, version],
  );
  const setName = (name: string) => setDrafts((d) => ({ ...d, [currentId]: { ...(d[currentId] ?? version), name } }));
  const patchStep = (id: string, fn: (s: Step) => Step) => setFlow((f) => ({ ...f, steps: f.steps.map((s) => (s.id === id ? fn(s) : s)) }));

  // ----- editing the graph -----
  const connect = (from: string, to: string) => {
    if (from === to) return;
    setFlow((f) => {
      // One line into each step: whatever pointed at `to` before lets go.
      const steps = f.steps.map((s) => ({ ...s, next: s.id === from ? to : s.next === to ? null : s.next }));
      const startAt = from === TRIGGER ? to : f.start === to ? null : f.start;
      return { start: startAt, steps };
    });
  };
  const disconnect = (from: string) => setFlow((f) => (from === TRIGGER ? { ...f, start: null } : { ...f, steps: f.steps.map((s) => (s.id === from ? { ...s, next: null } : s)) }));
  const removeStep = (id: string) =>
    setFlow((f) => {
      const gone = f.steps.find((s) => s.id === id);
      // Close the gap: the step before now points at the step after.
      const steps = f.steps.filter((s) => s.id !== id).map((s) => (s.next === id ? { ...s, next: gone?.next ?? null } : s));
      return { start: f.start === id ? (gone?.next ?? null) : f.start, steps };
    });
  const addStep = (type: StepType, at?: { x: number; y: number }) => {
    const id = uid();
    setFlow((f) => {
      const run = chain(f);
      const last = run.at(-1);
      const pos = at ?? (last ? { x: last.x, y: last.y + NODE_H + GAP_Y } : { x: 0, y: NODE_H + GAP_Y });
      const step = { id, type, x: snap(pos.x), y: snap(pos.y), next: null, config: defaultConfig(type, p.automation.name) } as Step;
      if (at) return { ...f, steps: [...f.steps, step] };
      // Clicked in the palette: add it to the end of the chain, already connected.
      return { start: f.start ?? id, steps: [...f.steps.map((s) => (last && s.id === last.id ? { ...s, next: id } : s)), step] };
    });
    setSel({ kind: "step", id });
  };

  // ----- versions -----
  const newVersion = () => {
    const id = `new-${uid()}`;
    const n = saved.length + Object.keys(drafts).filter((k) => !saved.some((v) => v.id === k)).length + 1;
    setDrafts((d) => ({ ...d, [id]: { id, name: `Version ${n}`, flow: structuredClone(flow) } }));
    setCurrentId(id);
    setSel({ kind: "trigger" });
    toast(`Version ${n} is a copy of ${version.name}. Change it, then save.`);
  };
  const pick = (id: string) => {
    setCurrentId(id);
    setSel({ kind: "trigger" });
  };

  const save = () =>
    start(async () => {
      const r = await saveAutomationFlowAction({
        automationId: p.automation.id,
        trigger: dirtyTrigger || isNew ? { enabled, hours: Number(hours) || 0 } : null,
        version: dirtyFlow || isNew ? { id: isNew ? null : currentId, name: version.name, flow } : null,
      });
      if (!r.ok) return void toast.error(r.message);
      toast.success(enabled ? "Automation on" : "Saved (off)");
      const id = r.data?.versionId;
      if (id) {
        const v = { ...version, id };
        setSaved((s) => (isNew ? [...s, v] : s.map((x) => (x.id === id ? v : x))));
        setDrafts((d) => {
          const rest = { ...d };
          delete rest[currentId];
          return rest;
        });
        setCurrentId(id);
      }
      router.refresh();
    });

  return (
    <div className="-mx-4 -mb-28 -mt-5 flex min-h-[calc(100dvh-56px-88px)] flex-col sm:-mx-6 lg:-mx-8 lg:-mb-5 lg:h-[calc(100dvh-56px)]">
      {/* Header: name, versions, save */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-4 py-3 sm:px-6">
        <Link href="/automations" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground" aria-label="All automations">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[16px] font-semibold">{p.automation.name}</h1>
          <p className="text-[12.5px] text-muted-foreground">{enabled ? "On" : "Off"} · {saved.length} version{saved.length === 1 ? "" : "s"}</p>
        </div>
        <div className="flex items-center gap-2">
          {problems.length > 0 && <span className="hidden text-[12.5px] text-warning sm:inline">{problems.length === 1 ? "1 thing to fix" : `${problems.length} things to fix`}</span>}
          {!ro && (
            <Button onClick={save} loading={pending} disabled={problems.length > 0 || (!dirtyFlow && !dirtyTrigger && !isNew)}>
              <Check /> Save
            </Button>
          )}
        </div>
        <div className="flex w-full items-center gap-1.5 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Versions">
          {[...saved, ...Object.values(drafts).filter((d) => !saved.some((v) => v.id === d.id))].map((v) => {
            const isLive = v.id === p.automation.activeVersionId;
            const dirty = !!drafts[v.id];
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={v.id === currentId}
                onClick={() => pick(v.id)}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] font-medium",
                  v.id === currentId ? "border-foreground bg-foreground text-background" : "border-border bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {isLive && <span className="size-1.5 rounded-full bg-success" aria-hidden />}
                {(drafts[v.id] ?? v).name}
                {isLive && <span className="sr-only"> (live)</span>}
                {dirty && <span aria-label="unsaved changes">•</span>}
              </button>
            );
          })}
          {!ro && (
            <button type="button" onClick={newVersion} className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border-strong px-3 py-1 text-[12.5px] font-medium text-muted-foreground hover:text-foreground">
              <Plus className="size-3.5" /> New version
            </button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Palette */}
        {!ro && (
          <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-border bg-surface px-3 py-2 [scrollbar-width:none] lg:w-52 lg:flex-col lg:overflow-visible lg:border-b-0 lg:border-r lg:p-3">
            <p className="hidden px-1 pb-1 text-[12px] font-medium text-muted-foreground lg:block">Steps. Drag onto the canvas or tap to add</p>
            {STEP_TYPES.map((t) => {
              const Icon = ICON[t];
              return (
                <button
                  key={t}
                  type="button"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("application/x-step", t)}
                  onClick={() => addStep(t)}
                  aria-label={`Add ${STEP_INFO[t].label}`}
                  className="flex shrink-0 cursor-grab items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-2 text-left text-[13px] shadow-sm hover:bg-surface-2 active:cursor-grabbing"
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-md text-white" style={{ background: TINT[t] }}>
                    <Icon className="size-3.5" aria-hidden />
                  </span>
                  <span>
                    <span className="block font-medium leading-tight">{STEP_INFO[t].label}</span>
                    <span className="hidden text-[11.5px] text-muted-foreground lg:block">{STEP_INFO[t].hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <Canvas
          flow={flow}
          sel={sel}
          setSel={setSel}
          ro={ro}
          trigger={{ name: p.automation.when, timing: hours === "0" || Number(hours) === 0 ? "Right away" : `${durationLabel(Math.round(Number(hours) * 60))} ${p.automation.timing}`, enabled }}
          onMove={(id, x, y) => patchStep(id, (s) => ({ ...s, x, y }))}
          onConnect={connect}
          onDisconnect={disconnect}
          onDrop={(t, at) => addStep(t, at)}
          onDelete={removeStep}
        />

        {/* Inspector */}
        <aside className="w-full shrink-0 overflow-y-auto border-t border-border bg-surface lg:w-[400px] lg:border-l lg:border-t-0">
          <div className="space-y-4 p-4">
            <div className="space-y-2 rounded-lg border border-border p-3">
              <label className="block text-[12px] font-medium text-muted-foreground" htmlFor="version-name">
                Version name
              </label>
              <Input id="version-name" value={version.name} onChange={(e) => setName(e.target.value)} disabled={ro} />
              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                {live ? (
                  <span className="inline-flex items-center gap-1 font-medium text-success">
                    <span className="size-1.5 rounded-full bg-success" /> Live. New runs use this version.
                  </span>
                ) : isNew ? (
                  <span className="text-muted-foreground">Not saved yet.</span>
                ) : (
                  !ro && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={pending}
                        onClick={() =>
                          start(async () => {
                            const r = await activateVersionAction(p.automation.id, currentId);
                            if (r.ok) toast.success(`${version.name} is live`);
                            else toast.error(r.message);
                            router.refresh();
                          })
                        }
                      >
                        Make live
                      </Button>
                      <Button
                        size="sm"
                        variant="danger-ghost"
                        onClick={() => {
                          if (!confirm(`Delete ${version.name}?`)) return;
                          start(async () => {
                            const r = await deleteVersionAction(p.automation.id, currentId);
                            if (!r.ok) return void toast.error(r.message);
                            setSaved((s) => s.filter((v) => v.id !== currentId));
                            setCurrentId(p.automation.activeVersionId);
                            router.refresh();
                          });
                        }}
                      >
                        <Trash2 /> Delete
                      </Button>
                    </>
                  )
                )}
                {!ro && !isNew && (
                  <button type="button" onClick={newVersion} className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline">
                    <Copy className="size-3.5" /> Copy to a new version
                  </button>
                )}
              </div>
            </div>
            {problems.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-warning/50 bg-warning-soft px-3 py-2 text-[12.5px]" aria-label="Things to fix">
                {problems.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
            {sel?.kind === "step" && flow.steps.some((s) => s.id === sel.id) ? (
              <StepInspector
                key={`${currentId}:${sel.id}`}
                step={flow.steps.find((s) => s.id === sel.id)!}
                ro={ro}
                fields={p.automation.fields}
                company={p.company}
                promotional={p.automation.promotional}
                members={p.members}
                automationId={p.automation.id}
                onChange={(config) => patchStep(sel.id, (s) => ({ ...s, config }) as Step)}
                onDelete={() => (removeStep(sel.id), setSel(null))}
              />
            ) : sel?.kind === "edge" ? (
              <div className="space-y-2 text-[13px]">
                <p className="font-semibold">Line selected</p>
                <p className="text-muted-foreground">Remove it to break the chain here, then drag from a step&apos;s bottom dot to another step to reconnect.</p>
                {!ro && (
                  <Button size="sm" variant="secondary" onClick={() => (disconnect(sel.from), setSel(null))}>
                    <X /> Remove line
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="flex items-center gap-2 text-[14px] font-semibold">
                  <Zap className="size-4 text-primary" aria-hidden /> When this happens
                </p>
                <p className="text-[13px] text-muted-foreground">{p.automation.when}. The steps below run in order, top to bottom.</p>
                {p.warning && <p className="rounded-lg border border-warning/50 bg-warning-soft px-3 py-2 text-[12.5px]">{p.warning}</p>}
                <label className="flex items-center gap-2 text-[14px]">
                  <Switch checked={enabled} onCheckedChange={setEnabled} disabled={ro} aria-label={`Turn ${p.automation.name} on`} /> {enabled ? "On" : "Off"}
                </label>
                <div>
                  <label htmlFor="trigger-hours" className="mb-1 block text-[13px] font-medium">
                    Send hours {p.automation.timing}
                  </label>
                  <Input id="trigger-hours" type="number" min={0} step="0.5" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} disabled={ro} className="w-32" />
                </div>
                <p className="text-[12.5px] text-muted-foreground">Turning it off cancels anything still waiting to go out.</p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

// ---------- Canvas ----------

type Link = { from: string; to: string; a: { x: number; y: number }; b: { x: number; y: number } };

function Canvas({
  flow,
  sel,
  setSel,
  ro,
  trigger,
  onMove,
  onConnect,
  onDisconnect,
  onDrop,
  onDelete,
}: {
  flow: Flow;
  sel: Sel;
  setSel: (s: Sel) => void;
  ro: boolean;
  trigger: { name: string; timing: string; enabled: boolean };
  onMove: (id: string, x: number, y: number) => void;
  onConnect: (from: string, to: string) => void;
  onDisconnect: (from: string) => void;
  onDrop: (t: StepType, at: { x: number; y: number }) => void;
  onDelete: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; px: number; py: number; ox: number; oy: number; moved: boolean } | null>(null);
  const [wire, setWire] = useState<{ from: string; x: number; y: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const pos = (id: string) => (id === TRIGGER ? { x: 0, y: 0 } : (flow.steps.find((s) => s.id === id) ?? { x: 0, y: 0 }));
  const links: Link[] = [];
  const out = (id: string) => ({ x: pos(id).x + NODE_W / 2, y: pos(id).y + NODE_H });
  const inn = (id: string) => ({ x: pos(id).x + NODE_W / 2, y: pos(id).y });
  if (flow.start && flow.steps.some((s) => s.id === flow.start)) links.push({ from: TRIGGER, to: flow.start, a: out(TRIGGER), b: inn(flow.start) });
  for (const s of flow.steps) if (s.next && flow.steps.some((x) => x.id === s.next)) links.push({ from: s.id, to: s.next, a: out(s.id), b: inn(s.next) });
  const run = new Set(chain(flow).map((s) => s.id));

  const xs = flow.steps.map((s) => s.x);
  const ys = flow.steps.map((s) => s.y);
  const minX = Math.min(0, ...xs);
  const minY = Math.min(0, ...ys);
  const w = Math.max(...xs, 0) - minX + NODE_W + PAD * 2 + 320;
  const h = Math.max(...ys, 0) - minY + NODE_H + PAD * 2 + 240;
  const ox = PAD - minX;
  const oy = PAD - minY;

  /** Pointer position in flow coordinates. */
  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - ox, y: e.clientY - r.top - oy };
  };

  // Delete / Backspace removes the selected step or line.
  useEffect(() => {
    if (ro) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.key === "Delete" || e.key === "Backspace")) return;
      const t = e.target as HTMLElement;
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (sel?.kind === "step") {
        onDelete(sel.id);
        setSel(null);
      } else if (sel?.kind === "edge") {
        onDisconnect(sel.from);
        setSel(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, ro, onDelete, onDisconnect, setSel]);

  const nodeDown = (e: RPointerEvent, id: string) => {
    if (ro || e.button !== 0) return setSel(id === TRIGGER ? { kind: "trigger" } : { kind: "step", id });
    if (id === TRIGGER) return setSel({ kind: "trigger" });
    const s = flow.steps.find((x) => x.id === id)!;
    drag.current = { id, px: e.clientX, py: e.clientY, ox: s.x, oy: s.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSel({ kind: "step", id });
  };
  const selectNode = (id: string) => setSel(id === TRIGGER ? { kind: "trigger" } : { kind: "step", id });
  const nodeMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.px;
    const dy = e.clientY - d.py;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    onMove(d.id, snap(d.ox + dx), snap(d.oy + dy));
  };
  const nodeUp = () => {
    drag.current = null;
  };

  const portDown = (e: RPointerEvent, from: string) => {
    e.stopPropagation();
    if (ro) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setWire({ from, ...at(e) });
  };
  const portMove = (e: RPointerEvent) => {
    if (!wire) return;
    setWire({ ...wire, ...at(e) });
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-node]");
    setOver(el && el.dataset.node !== wire.from && el.dataset.node !== TRIGGER ? el.dataset.node! : null);
  };
  const portUp = (e: RPointerEvent) => {
    if (!wire) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-node]");
    const to = el?.dataset.node;
    if (to && to !== TRIGGER && to !== wire.from) onConnect(wire.from, to);
    setWire(null);
    setOver(null);
  };

  const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dy = Math.max(40, Math.abs(b.y - a.y) / 2);
    return `M ${a.x + ox} ${a.y + oy} C ${a.x + ox} ${a.y + oy + dy}, ${b.x + ox} ${b.y + oy - dy}, ${b.x + ox} ${b.y + oy}`;
  };

  return (
    <div
      className="relative min-h-[420px] flex-1 overflow-auto bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:16px_16px]"
      onDragOver={(e) => {
        if (!ro && e.dataTransfer.types.includes("application/x-step")) e.preventDefault();
      }}
      onDrop={(e) => {
        const t = e.dataTransfer.getData("application/x-step") as StepType;
        if (!t || !box.current) return;
        e.preventDefault();
        const p = at(e);
        onDrop(t, { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 });
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.bg) setSel(null);
      }}
    >
      <div ref={box} data-bg="1" className="relative" style={{ width: w, height: h }} aria-label="Automation steps" role="group">
        <svg className="pointer-events-none absolute inset-0" width={w} height={h} aria-hidden>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--muted-foreground)" />
            </marker>
            <marker id="arrow-sel" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--primary)" />
            </marker>
          </defs>
          {links.map((l) => {
            const on = sel?.kind === "edge" && sel.from === l.from;
            return (
              <g key={l.from} className="pointer-events-auto cursor-pointer" onPointerDown={(e) => (e.stopPropagation(), setSel({ kind: "edge", from: l.from }))}>
                <path d={curve(l.a, l.b)} stroke="transparent" strokeWidth={16} fill="none" />
                <path d={curve(l.a, l.b)} stroke={on ? "var(--primary)" : "var(--muted-foreground)"} strokeWidth={on ? 2.5 : 2} fill="none" markerEnd={`url(#${on ? "arrow-sel" : "arrow"})`} />
              </g>
            );
          })}
          {wire && <path d={curve(out(wire.from), { x: wire.x, y: wire.y })} stroke="var(--primary)" strokeWidth={2} strokeDasharray="5 4" fill="none" />}
        </svg>

        {/* Line delete buttons sit on the line's middle */}
        {!ro &&
          links
            .filter((l) => sel?.kind === "edge" && sel.from === l.from)
            .map((l) => (
              <button
                key={`x-${l.from}`}
                type="button"
                aria-label="Remove this line"
                onClick={() => (onDisconnect(l.from), setSel(null))}
                className="absolute z-10 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-border bg-surface text-muted-foreground shadow hover:text-danger"
                style={{ left: (l.a.x + l.b.x) / 2 + ox, top: (l.a.y + l.b.y) / 2 + oy }}
              >
                <X className="size-3.5" />
              </button>
            ))}

        {/* Trigger */}
        <Node
          id={TRIGGER}
          x={ox}
          y={oy}
          selected={sel?.kind === "trigger"}
          over={false}
          ro={ro}
          tint="var(--primary)"
          icon={Zap}
          title="When this happens"
          summary={`${trigger.name} · ${trigger.timing}`}
          badge={trigger.enabled ? "On" : "Off"}
          onDown={nodeDown}
          onSelect={selectNode}
          onMove={nodeMove}
          onUp={nodeUp}
          onPortDown={portDown}
          onPortMove={portMove}
          onPortUp={portUp}
          hasIn={false}
        />
        {flow.steps.map((s) => (
          <Node
            key={s.id}
            id={s.id}
            x={s.x + ox}
            y={s.y + oy}
            selected={sel?.kind === "step" && sel.id === s.id}
            over={over === s.id}
            loose={!run.has(s.id)}
            ro={ro}
            tint={TINT[s.type]}
            icon={ICON[s.type]}
            title={STEP_INFO[s.type].label}
            summary={stepSummary(s)}
            onDown={nodeDown}
            onSelect={selectNode}
            onMove={nodeMove}
            onUp={nodeUp}
            onPortDown={portDown}
            onPortMove={portMove}
            onPortUp={portUp}
            hasIn
          />
        ))}
      </div>
    </div>
  );
}

function Node(p: {
  id: string;
  x: number;
  y: number;
  selected: boolean;
  over: boolean;
  loose?: boolean;
  ro: boolean;
  tint: string;
  icon: typeof Zap;
  title: string;
  summary: string;
  badge?: string;
  hasIn: boolean;
  onDown: (e: RPointerEvent, id: string) => void;
  onSelect: (id: string) => void;
  onMove: (e: RPointerEvent) => void;
  onUp: () => void;
  onPortDown: (e: RPointerEvent, id: string) => void;
  onPortMove: (e: RPointerEvent) => void;
  onPortUp: (e: RPointerEvent) => void;
}) {
  const Icon = p.icon;
  return (
    <div
      data-node={p.id}
      role="button"
      tabIndex={0}
      aria-pressed={p.selected}
      aria-label={`${p.title}: ${p.summary}`}
      onPointerDown={(e) => p.onDown(e, p.id)}
      onPointerMove={p.onMove}
      onPointerUp={p.onUp}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), p.onSelect(p.id))}
      className={cn(
        "absolute flex touch-none select-none items-center gap-3 rounded-xl border bg-surface px-3 shadow-sm transition-shadow",
        !p.ro && p.id !== TRIGGER && "cursor-grab active:cursor-grabbing",
        p.selected ? "border-primary ring-2 ring-primary/30" : p.over ? "border-primary" : "border-border",
        p.loose && "border-dashed opacity-80",
      )}
      style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
    >
      <span className="absolute inset-y-0 left-0 w-1 rounded-l-xl" style={{ background: p.tint }} aria-hidden />
      <span className="grid size-9 shrink-0 place-items-center rounded-lg text-white" style={{ background: p.tint }}>
        <Icon className="size-4.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[13.5px] font-semibold">
          {p.title}
          {p.badge && <span className={cn("rounded-full px-1.5 py-px text-[10.5px] font-medium", p.badge === "On" ? "bg-success-soft text-success" : "bg-surface-2 text-muted-foreground")}>{p.badge}</span>}
        </span>
        <span className="block truncate text-[12px] text-muted-foreground">{p.summary}</span>
      </span>
      {p.hasIn && <span className="absolute -top-[5px] left-1/2 size-2.5 -translate-x-1/2 rounded-full border-2 border-surface bg-muted-foreground" aria-hidden />}
      {!p.ro && (
        <span
          role="presentation"
          title="Drag to connect"
          onPointerDown={(e) => p.onPortDown(e, p.id)}
          onPointerMove={p.onPortMove}
          onPointerUp={p.onPortUp}
          className="absolute -bottom-[9px] left-1/2 grid size-[18px] -translate-x-1/2 cursor-crosshair touch-none place-items-center rounded-full border-2 border-primary bg-surface hover:scale-110"
        >
          <span className="size-1.5 rounded-full bg-primary" />
        </span>
      )}
    </div>
  );
}

// ---------- Inspector ----------

function StepInspector({
  step,
  ro,
  fields,
  company,
  promotional,
  members,
  automationId,
  onChange,
  onDelete,
}: {
  step: Step;
  ro: boolean;
  fields: string[];
  company: string;
  promotional: boolean;
  members: { userId: string; name: string }[];
  automationId: string;
  onChange: (c: Step["config"]) => void;
  onDelete: () => void;
}) {
  const Icon = ICON[step.type];
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-md text-white" style={{ background: TINT[step.type] }}>
          <Icon className="size-4" aria-hidden />
        </span>
        <p className="flex-1 text-[14px] font-semibold">{STEP_INFO[step.type].label}</p>
        {!ro && (
          <Button size="sm" variant="danger-ghost" onClick={onDelete} aria-label="Delete step">
            <Trash2 />
          </Button>
        )}
      </div>
      {step.type === "send_message" && <MessageEditor c={step.config as SendMessage} ro={ro} fields={fields} company={company} promotional={promotional} automationId={automationId} onChange={onChange} />}
      {(step.type === "notify_admin" || step.type === "notify_team") && (
        <NotifyEditor c={step.config as StepConfig["notify_admin"] & Partial<StepConfig["notify_team"]>} team={step.type === "notify_team"} ro={ro} fields={fields} onChange={onChange} />
      )}
      {step.type === "create_task" && <TaskEditor c={step.config as StepConfig["create_task"]} ro={ro} fields={fields} members={members} onChange={onChange} />}
      {step.type === "delay" && <DelayEditor c={step.config as StepConfig["delay"]} ro={ro} onChange={onChange} />}
      {step.type === "wait_reply" && (
        <div className="space-y-2">
          <p className="text-[13px] text-muted-foreground">Waits, then checks the inbox. If they&apos;ve texted back since the last step, the rest stops so they don&apos;t get chased after answering.</p>
          <label className="block text-[13px] font-medium" htmlFor="wait-hours">
            Hours to wait
          </label>
          <Input id="wait-hours" type="number" min={1} max={720} value={(step.config as StepConfig["wait_reply"]).hours} disabled={ro} onChange={(e) => onChange({ hours: Math.max(1, Math.min(720, Number(e.target.value) || 1)) })} className="w-32" />
        </div>
      )}
    </div>
  );
}

/** Inserts `{field}` where the cursor is in the box with this id. */
function inserter(id: string, value: string, set: (v: string) => void) {
  return (k: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    const tag = `{${k}}`;
    const s = el?.selectionStart ?? value.length;
    const e = el?.selectionEnd ?? value.length;
    set(value.slice(0, s) + tag + value.slice(e));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(s + tag.length, s + tag.length);
    });
  };
}

function Chips({ fields, onPick, disabled }: { fields: string[]; onPick: (k: string) => void; disabled: boolean }) {
  return (
    <div className="flex flex-wrap gap-1" aria-label="Insert a field">
      {fields.map((f) => (
        <button key={f} type="button" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(f)} className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[11.5px] font-medium text-muted-foreground hover:border-primary hover:text-primary disabled:opacity-50">
          + {FIELD_LABEL[f] ?? f}
        </button>
      ))}
    </div>
  );
}

function MessageEditor({ c, ro, fields, company, promotional, automationId, onChange }: { c: SendMessage; ro: boolean; fields: string[]; company: string; promotional: boolean; automationId: string; onChange: (c: SendMessage) => void }) {
  const [tab, setTab] = useState<"sms" | "email">(c.sms.on || !c.email.on ? "sms" : "email");
  const [pending, start] = useTransition();
  const sms = inserter("msg-sms", c.sms.body, (v) => onChange({ ...c, sms: { ...c.sms, body: v } }));
  const subject = inserter("msg-subject", c.email.subject, (v) => onChange({ ...c, email: { ...c.email, subject: v } }));
  const body = inserter("msg-body", c.email.body, (v) => onChange({ ...c, email: { ...c.email, body: v } }));
  const [focus, setFocus] = useState<"subject" | "body">("body");
  const vars = { ...SAMPLE, company };
  const text = renderTemplate(c.sms.body, vars) + (promotional ? " Reply STOP to opt out." : "");
  const segments = text.length <= 160 ? 1 : Math.ceil(text.length / 153);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1" role="tablist" aria-label="Message">
        {(
          [
            ["sms", "Text", MessageSquare, c.sms.on],
            ["email", "Email", Mail, c.email.on],
          ] as const
        ).map(([k, label, Ico, on]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[13px]", tab === k ? "bg-surface font-medium shadow-sm" : "text-muted-foreground")}>
            <Ico className="size-3.5" aria-hidden /> {label}
            <span className={cn("size-1.5 rounded-full", on ? "bg-success" : "bg-border-strong")} aria-label={on ? "on" : "off"} />
          </button>
        ))}
      </div>

      {tab === "sms" ? (
        <div className="space-y-2" role="tabpanel">
          <label className="flex items-center gap-2 text-[13.5px]">
            <Switch checked={c.sms.on} disabled={ro} onCheckedChange={(on) => onChange({ ...c, sms: { ...c.sms, on } })} aria-label="Send a text" /> Send a text
          </label>
          <Textarea
            id="msg-sms"
            aria-label="Text message"
            rows={4}
            maxLength={600}
            value={c.sms.body}
            disabled={ro || !c.sms.on}
            onChange={(e) => onChange({ ...c, sms: { ...c.sms, body: e.target.value } })}
          />
          <Chips fields={fields} disabled={ro || !c.sms.on} onPick={sms} />
          {c.sms.on && c.sms.body.trim() && (
            <div className="rounded-xl bg-surface-2 p-3">
              <p className="mb-1.5 text-[11.5px] text-muted-foreground">
                Preview · {text.length} characters · {segments} text{segments === 1 ? "" : "s"}
              </p>
              <p className="w-fit max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-bl-md bg-primary px-3 py-2 text-[13px] text-primary-foreground">{text}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2" role="tabpanel">
          <label className="flex items-center gap-2 text-[13.5px]">
            <Switch checked={c.email.on} disabled={ro} onCheckedChange={(on) => onChange({ ...c, email: { ...c.email, on } })} aria-label="Send an email" /> Send an email
          </label>
          <Input
            id="msg-subject"
            aria-label="Email subject"
            placeholder="Subject"
            value={c.email.subject}
            disabled={ro || !c.email.on}
            onFocus={() => setFocus("subject")}
            onChange={(e) => onChange({ ...c, email: { ...c.email, subject: e.target.value } })}
          />
          <Textarea
            id="msg-body"
            aria-label="Email body"
            rows={8}
            value={c.email.body}
            disabled={ro || !c.email.on}
            onFocus={() => setFocus("body")}
            onChange={(e) => onChange({ ...c, email: { ...c.email, body: e.target.value } })}
          />
          <Chips fields={fields} disabled={ro || !c.email.on} onPick={focus === "subject" ? subject : body} />
          {c.email.on && c.email.body.trim() && (
            <div className="overflow-hidden rounded-xl border border-border">
              <p className="border-b border-border bg-surface-2 px-3 py-2 text-[12.5px]">
                <span className="text-muted-foreground">Subject: </span>
                <span className="font-medium">{renderTemplate(c.email.subject, vars)}</span>
              </p>
              <p className="whitespace-pre-wrap px-3 py-2.5 text-[13px]">{renderTemplate(c.email.body, vars)}</p>
            </div>
          )}
        </div>
      )}

      {c.sms.on && c.email.on && (
        <label className="flex items-start gap-2 rounded-lg border border-border p-2.5 text-[13px]">
          <input type="checkbox" className="mt-0.5" checked={c.emailIfNoText} disabled={ro} onChange={(e) => onChange({ ...c, emailIfNoText: e.target.checked })} />
          <span>
            Only email when the text can&apos;t go out
            <span className="block text-[12px] text-muted-foreground">No mobile number or they opted out of texts. Off sends both.</span>
          </span>
        </label>
      )}
      {promotional && <p className="text-[12px] text-muted-foreground">Only goes to customers who haven&apos;t opted out. &ldquo;Reply STOP to opt out.&rdquo; is added to texts.</p>}
      {!ro && (
        <Button
          size="sm"
          variant="secondary"
          loading={pending}
          disabled={!(c.sms.on && c.sms.body.trim()) && !(c.email.on && c.email.body.trim())}
          onClick={() =>
            start(async () => {
              const r = await sendTestAction(automationId, c);
              if (r.ok) toast.success(r.message);
              else toast.error(r.message);
            })
          }
        >
          <Send /> Send me a test
        </Button>
      )}
    </div>
  );
}

function NotifyEditor({ c, team, ro, fields, onChange }: { c: { title: string; body: string; group?: StepConfig["notify_team"]["group"] }; team: boolean; ro: boolean; fields: string[]; onChange: (c: never) => void }) {
  const title = inserter("notify-title", c.title, (v) => onChange({ ...c, title: v } as never));
  return (
    <div className="space-y-2">
      {team && (
        <>
          <label className="block text-[13px] font-medium" htmlFor="notify-group">
            Who
          </label>
          <Select id="notify-group" value={c.group} disabled={ro} onChange={(e) => onChange({ ...c, group: e.target.value } as never)}>
            {TEAM_GROUPS.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </Select>
        </>
      )}
      {!team && <p className="text-[13px] text-muted-foreground">Owners and admins get it in their notifications, linked to the job, invoice or lead.</p>}
      <label className="block text-[13px] font-medium" htmlFor="notify-title">
        Title
      </label>
      <Input id="notify-title" value={c.title} disabled={ro} onChange={(e) => onChange({ ...c, title: e.target.value } as never)} />
      <Chips fields={fields} disabled={ro} onPick={title} />
      <label className="block text-[13px] font-medium" htmlFor="notify-body">
        Details (optional)
      </label>
      <Textarea id="notify-body" rows={3} value={c.body} disabled={ro} onChange={(e) => onChange({ ...c, body: e.target.value } as never)} />
    </div>
  );
}

function TaskEditor({ c, ro, fields, members, onChange }: { c: StepConfig["create_task"]; ro: boolean; fields: string[]; members: { userId: string; name: string }[]; onChange: (c: StepConfig["create_task"]) => void }) {
  const title = inserter("task-title", c.title, (v) => onChange({ ...c, title: v }));
  return (
    <div className="space-y-2">
      <label className="block text-[13px] font-medium" htmlFor="task-title">
        Task
      </label>
      <Input id="task-title" value={c.title} disabled={ro} onChange={(e) => onChange({ ...c, title: e.target.value })} />
      <Chips fields={fields} disabled={ro} onPick={title} />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="task-who">
            Assign to
          </label>
          <Select id="task-who" value={c.assigneeId ?? ""} disabled={ro} onChange={(e) => onChange({ ...c, assigneeId: e.target.value || null })}>
            <option value="">Nobody (anyone can pick it up)</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="task-due">
            Due in (hours)
          </label>
          <Input id="task-due" type="number" min={0} max={720} value={c.dueInHours} disabled={ro} onChange={(e) => onChange({ ...c, dueInHours: Math.max(0, Math.min(720, Number(e.target.value) || 0)) })} />
        </div>
      </div>
    </div>
  );
}

const DELAY_UNITS = [
  ["min", 1],
  ["hours", 60],
  ["days", 1440],
] as const;

function DelayEditor({ c, ro, onChange }: { c: StepConfig["delay"]; ro: boolean; onChange: (c: StepConfig["delay"]) => void }) {
  const [unit, setUnit] = useState<number>(c.minutes % 1440 === 0 ? 1440 : c.minutes % 60 === 0 ? 60 : 1);
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-muted-foreground">Pauses before the next step.</p>
      <div className="flex gap-2">
        <Input aria-label="Wait for" type="number" min={1} value={c.minutes / unit} disabled={ro} onChange={(e) => onChange({ minutes: Math.max(1, Math.round((Number(e.target.value) || 1) * unit)) })} className="w-28" />
        <Select
          aria-label="Unit"
          value={unit}
          disabled={ro}
          onChange={(e) => {
            // Keep the number, change what it counts: "2 hours" becomes "2 days".
            const next = Number(e.target.value);
            onChange({ minutes: Math.max(1, Math.round((c.minutes / unit) * next)) });
            setUnit(next);
          }}
          className="w-32"
        >
          {DELAY_UNITS.map(([l, m]) => (
            <option key={l} value={m}>
              {l}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}

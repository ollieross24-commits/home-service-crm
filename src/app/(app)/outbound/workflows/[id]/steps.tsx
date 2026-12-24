"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Bell, CircleStop, Clock, Copy, GitBranch, Kanban, ListTodo, ListTree, Mail, MessageSquare, MessageSquareReply, MoreHorizontal, PhoneForwarded, Plus, ScanSearch, Share2, StickyNote, Tag, Trash2, UserRound, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownGroup, DropdownItem, DropdownLabel, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import type { FilterField } from "@/lib/outbound-filters";
import { MAX_DEPTH, STEP_INFO, STEP_TYPES, branches, newId, newStep, stepProblem, waitLabel, type Step, type StepType } from "@/lib/outbound-workflows";
import { cn } from "@/lib/utils";
import { MessageFields, type Extras, type Template } from "../../message-fields";
import { RuleRows, rulesText } from "../../rule-rows";

type Named = { id: string; name: string };
export type StepCtx = { all: FilterField[]; tags: string[]; owners: Named[]; lists: Named[]; stages: Named[]; apps: Named[]; templates: Template[]; extras: Extras; here: Record<string, number>; readOnly: boolean };
const ICON: Record<StepType, LucideIcon> = { text: MessageSquare, email: Mail, wait: Clock, wait_reply: MessageSquareReply, if: GitBranch, stop: CircleStop, tag: Tag, deal: Kanban, owner: UserRound, list: ListTree, note: StickyNote, todo: ListTodo, call_back: PhoneForwarded, notify: Bell, app: Share2, report: ScanSearch };
const GROUPS = ["Message", "Timing", "Update", "Your team", "Other apps"] as const;

const nameOf = (rows: Named[], id: string) => rows.find((r) => r.id === id)?.name ?? "someone who left";
const ctxName = (rows: Named[], id: string) => rows.find((r) => r.id === id)?.name ?? "an app that was removed";
/** What a step does, said with its own details. */
function sentence(s: Step, c: StepCtx): string {
  const line = (t: string) => t.replace(/\s+/g, " ").trim();
  if (stepProblem(s) && !branches(s)) return STEP_INFO[s.type].label;
  switch (s.type) {
    case "text":
      return `Text: ${line(s.body)}`;
    case "email":
      return `Email: ${s.subject}`;
    case "wait":
      return `Wait ${waitLabel(s.minutes)}`;
    case "wait_reply":
      return `Wait up to ${waitLabel(s.minutes)} for a reply`;
    case "if":
      return s.rules.length ? `If ${rulesText(c.all, s.rules)}` : "Check something";
    case "tag":
      return [s.add && `Add the tag ${s.add}`, s.remove && `${s.add ? "remove" : "Remove"} the tag ${s.remove}`].filter(Boolean).join(", ");
    case "deal":
      return `Move or add a deal in ${nameOf(c.stages, s.stageId)}`;
    case "owner":
      return `Give them to ${nameOf(c.owners, s.userId)}`;
    case "list":
      return `Move to ${nameOf(c.lists, s.listId)}`;
    case "todo":
      return `To-do: ${s.title}`;
    case "call_back":
      return s.hours ? `Put in the call queue after ${waitLabel(s.hours * 60)}` : "Put in the call queue now";
    case "notify":
      return `Alert ${s.userId ? nameOf(c.owners, s.userId) : "the owner"}: ${s.title}`;
    case "note":
      return `Note: ${line(s.body)}`;
    case "app":
      return `Send to ${ctxName(c.apps, s.appId)}`;
    case "report":
      return "Check their website";
    case "stop":
      return "Stop here";
  }
}

const copyOf = (s: Step): Step => ({ ...s, id: newId(), ...(branches(s) ? { yes: s.yes.map(copyOf), no: s.no.map(copyOf) } : {}) }) as Step;

export function StepList({ steps, onChange, ctx, level }: { steps: Step[]; onChange: (s: Step[]) => void; ctx: StepCtx; level: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const put = (i: number, s: Step) => onChange([...steps.slice(0, i), s, ...steps.slice(i)]);
  const add = (i: number, type: StepType) => {
    const s = newStep(type);
    put(i, s);
    if (type !== "stop") setOpen(s.id);
  };
  const move = (i: number, by: number) => {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  return (
    <ol className="relative">
      {steps.map((s, i) => {
        const Icon = ICON[s.type];
        const bad = stepProblem(s);
        const isOpen = open === s.id;
        const n = ctx.here[s.id];
        return (
          <li key={s.id}>
            {i > 0 && <Gap onAdd={(t) => add(i, t)} level={level} readOnly={ctx.readOnly} />}
            <div className={cn("rounded-md border bg-surface", isOpen ? "border-border-strong" : "border-border")}>
              <div className="flex items-center gap-1 pr-1.5">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2.5 text-left hover:bg-surface-2/60">
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-[13.5px]", isOpen ? "font-medium" : "truncate")}>{isOpen ? STEP_INFO[s.type].label : sentence(s, ctx)}</span>
                    {bad && !isOpen && <span className="block text-[12.5px] text-warning">{bad}</span>}
                  </span>
                  {n > 0 && <Badge tone="primary">{n} here</Badge>}
                </button>
                {!ctx.readOnly && (
                  <Dropdown>
                    <DropdownTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Change step ${i + 1}, ${STEP_INFO[s.type].label}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownTrigger>
                    <DropdownContent>
                      <DropdownItem disabled={i === 0} onSelect={() => move(i, -1)}>
                        <ArrowUp /> Move up
                      </DropdownItem>
                      <DropdownItem disabled={i === steps.length - 1} onSelect={() => move(i, 1)}>
                        <ArrowDown /> Move down
                      </DropdownItem>
                      <DropdownItem onSelect={() => put(i + 1, copyOf(s))}>
                        <Copy /> Copy
                      </DropdownItem>
                      <DropdownItem onSelect={() => onChange(steps.filter((x) => x.id !== s.id))}>
                        <Trash2 /> Delete
                      </DropdownItem>
                    </DropdownContent>
                  </Dropdown>
                )}
              </div>
              {isOpen && s.type !== "stop" && (
                <fieldset disabled={ctx.readOnly} className="space-y-3 border-t border-border px-3 py-3 sm:px-4">
                  <StepFields s={s} set={(x) => onChange(steps.map((y) => (y.id === s.id ? x : y)))} ctx={ctx} />
                </fieldset>
              )}
            </div>
            {branches(s) && (
              <div className="ml-4 mt-2 space-y-3 border-l-2 border-border pl-3 sm:ml-5 sm:pl-5">
                {(["yes", "no"] as const).map((side) => (
                  <section key={side} aria-label={sideLabel(s, side)}>
                    <h3 className="mb-1.5 text-[13px] font-medium text-muted-foreground">{sideLabel(s, side)}</h3>
                    <StepList steps={s[side]} onChange={(b) => onChange(steps.map((y) => (y.id === s.id ? ({ ...s, [side]: b } as Step) : y)))} ctx={ctx} level={level + 1} />
                  </section>
                ))}
              </div>
            )}
          </li>
        );
      })}
      {(!ctx.readOnly || !steps.length) && (
        <li className={steps.length ? "pt-3" : undefined}>{ctx.readOnly ? <p className="text-[13px] text-muted-foreground">Nothing. They carry on below.</p> : <AddStep onAdd={(t) => add(steps.length, t)} level={level} />}</li>
      )}
    </ol>
  );
}

const sideLabel = (s: Step, side: "yes" | "no") => (s.type === "if" ? (side === "yes" ? "If so" : "If not") : side === "yes" ? "They reply" : "No reply");

function Menu({ onAdd, level }: { onAdd: (t: StepType) => void; level: number }) {
  // A fork at the deepest level would have nowhere to go.
  const types = STEP_TYPES.filter((t) => level < MAX_DEPTH || (t !== "if" && t !== "wait_reply"));
  return (
    <DropdownContent align="start" className="max-h-[min(440px,var(--radix-dropdown-menu-content-available-height))] w-60 overflow-y-auto">
      {GROUPS.map((g) => (
        <DropdownGroup key={g}>
          <DropdownLabel>{g}</DropdownLabel>
          {types
            .filter((t) => STEP_INFO[t].group === g)
            .map((t) => {
              const Icon = ICON[t];
              return (
                <DropdownItem key={t} onSelect={() => onAdd(t)}>
                  <Icon /> {STEP_INFO[t].label}
                </DropdownItem>
              );
            })}
        </DropdownGroup>
      ))}
    </DropdownContent>
  );
}

function AddStep({ onAdd, level }: { onAdd: (t: StepType) => void; level: number }) {
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button type="button" size="sm" variant="secondary">
          <Plus /> Add a step
        </Button>
      </DropdownTrigger>
      <Menu onAdd={onAdd} level={level} />
    </Dropdown>
  );
}

/** The line between two steps, with a quiet button to put one in between. */
function Gap({ onAdd, level, readOnly }: { onAdd: (t: StepType) => void; level: number; readOnly: boolean }) {
  return (
    <div className="relative flex h-7 items-center pl-[9px]">
      <span aria-hidden className="absolute inset-y-0 left-[19px] w-px bg-border-strong" />
      {!readOnly && (
        <Dropdown>
          <DropdownTrigger asChild>
            <button type="button" aria-label="Add a step here" className="relative grid size-5 place-items-center rounded-full border border-border-strong bg-surface text-muted-foreground after:absolute after:-inset-2 hover:border-primary hover:text-primary">
              <Plus className="size-3" />
            </button>
          </DropdownTrigger>
          <Menu onAdd={onAdd} level={level} />
        </Dropdown>
      )}
    </div>
  );
}

function StepFields({ s, set, ctx }: { s: Step; set: (s: Step) => void; ctx: StepCtx }) {
  const id = `st-${s.id}`;
  const pick = (label: string, value: string, rows: Named[], onPick: (v: string) => void, none: string) => (
    <Field label={label} htmlFor={`${id}-pick`}>
      <Select id={`${id}-pick`} value={value} onChange={(e) => onPick(e.target.value)}>
        <option value="">{none}</option>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </Select>
    </Field>
  );
  switch (s.type) {
    case "text":
    case "email":
      return <MessageFields id={id} auto v={{ channel: s.type === "text" ? "sms" : "email", subject: s.type === "email" ? s.subject : "", body: s.body }} set={(w) => set(s.type === "text" ? { ...s, body: w.body } : { ...s, subject: w.subject, body: w.body })} templates={ctx.templates} extras={ctx.extras} />;
    case "wait":
      return <Duration id={id} label="Wait for" minutes={s.minutes} onChange={(minutes) => set({ ...s, minutes })} />;
    case "wait_reply":
      return <Duration id={id} label="Wait up to" minutes={s.minutes} onChange={(minutes) => set({ ...s, minutes })} />;
    case "if":
      return (
        <>
          <RuleRows all={ctx.all} rules={s.rules} onChange={(rules) => set({ ...s, rules })} tags={ctx.tags} narrow />
          {s.rules.length < 12 && (
            <Button type="button" size="sm" variant="ghost" className="-ml-2" onClick={() => set({ ...s, rules: [...s.rules, { field: "stage", op: "is", value: "" }] })}>
              <Plus /> {s.rules.length ? "And also" : "Add what to check"}
            </Button>
          )}
        </>
      );
    case "tag":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Add" htmlFor={`${id}-add`}>
            <Input id={`${id}-add`} list={`${id}-tags`} value={s.add} onChange={(e) => set({ ...s, add: e.target.value })} maxLength={40} />
          </Field>
          <Field label="Remove" htmlFor={`${id}-remove`}>
            <Input id={`${id}-remove`} list={`${id}-tags`} value={s.remove} onChange={(e) => set({ ...s, remove: e.target.value })} maxLength={40} />
          </Field>
          <datalist id={`${id}-tags`}>
            {ctx.tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
      );
    case "deal":
      return pick("Stage", s.stageId, ctx.stages, (stageId) => set({ ...s, stageId }), "Choose a stage");
    case "owner":
      return pick("New owner", s.userId, ctx.owners, (userId) => set({ ...s, userId }), "Choose someone");
    case "list":
      return pick("Call list", s.listId, ctx.lists, (listId) => set({ ...s, listId }), "Choose a call list");
    case "todo":
    case "notify":
      return (
        <>
          <Field label={s.type === "todo" ? "What to do" : "What it says"} htmlFor={`${id}-title`}>
            <Input id={`${id}-title`} value={s.title} onChange={(e) => set({ ...s, title: e.target.value })} maxLength={200} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {pick("For", s.userId, ctx.owners, (userId) => set({ ...s, userId }), "Whoever owns the prospect")}
            {s.type === "todo" && <Hours id={id} label="Due" value={s.hours} onChange={(hours) => set({ ...s, hours })} now="Right away" />}
          </div>
        </>
      );
    case "call_back":
      return <Hours id={id} label="Call them" value={s.hours} onChange={(hours) => set({ ...s, hours })} now="Right away" />;
    case "note":
      return (
        <Field label="Note" htmlFor={`${id}-note`}>
          <Textarea id={`${id}-note`} rows={3} value={s.body} onChange={(e) => set({ ...s, body: e.target.value })} maxLength={2000} />
        </Field>
      );
    case "app":
      return (
        <>
          {pick("App", s.appId, ctx.apps, (appId) => set({ ...s, appId }), "Choose an app")}
          <p className="text-[12.5px] leading-5 text-muted-foreground">
            It gets their name, company, email, phone, stage, tags and your own fields.{" "}
            <Link href="/outbound/apps" className="text-foreground underline underline-offset-4">
              {ctx.apps.length ? "Connected apps" : "Connect an app first"}
            </Link>
          </p>
        </>
      );
    case "report":
      return (
        <p className="text-[13px] leading-5 text-muted-foreground">
          Squall opens the website on their record and makes a report on it. Put it in a message after this step with Insert a detail, Their website report. A report from the last 30 days is used again. Nobody without a website gets a message that needs one.
        </p>
      );
    case "stop":
      return null;
  }
}

const UNITS = [
  { m: 1, label: "minutes" },
  { m: 60, label: "hours" },
  { m: 1440, label: "days" },
];
function Duration({ id, label, minutes, onChange }: { id: string; label: string; minutes: number; onChange: (m: number) => void }) {
  const [unit, setUnit] = useState(minutes % 1440 === 0 ? 1440 : minutes % 60 === 0 ? 60 : 1);
  const [n, setN] = useState(String(minutes / unit));
  const say = (text: string, u: number) => {
    setN(text);
    setUnit(u);
    const v = Math.round(Number(text) * u);
    if (v >= 1 && v <= 525_600) onChange(v);
  };
  return (
    <div className="flex items-end gap-2">
      <Field label={label} htmlFor={`${id}-n`}>
        <Input id={`${id}-n`} inputMode="numeric" className="w-24" value={n} onChange={(e) => say(e.target.value, unit)} onBlur={() => setN(String(minutes / unit))} />
      </Field>
      <Select aria-label="Unit" className="w-32" value={unit} onChange={(e) => say(n, Number(e.target.value))}>
        {UNITS.map((u) => (
          <option key={u.m} value={u.m}>
            {u.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

const HOURS = [1, 2, 4, 24, 48, 72, 168];
function Hours({ id, label, value, onChange, now }: { id: string; label: string; value: number; onChange: (h: number) => void; now: string }) {
  return (
    <Field label={label} htmlFor={`${id}-hours`}>
      <Select id={`${id}-hours`} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={0}>{now}</option>
        {[...new Set([...HOURS, ...(value ? [value] : [])])].sort((a, b) => a - b).map((h) => (
          <option key={h} value={h}>
            {`${waitLabel(h * 60)} later`}
          </option>
        ))}
      </Select>
    </Field>
  );
}

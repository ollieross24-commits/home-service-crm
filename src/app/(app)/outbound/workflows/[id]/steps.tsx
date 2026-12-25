"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Bell, BellOff, CalendarCheck, CalendarClock, CircleCheck, CircleStop, Clock, Copy, FileInput, FileSignature, Gauge, GitBranch, GraduationCap, HandCoins, Hourglass, Kanban, ListTodo, ListTree, type LucideIcon, Mail, MessageSquare, MessageSquareReply, MoreHorizontal, PhoneForwarded, Plus, ScanSearch, Share2, SkipForward, Split, StickyNote, Tag, TextCursorInput, Trash2, UserRound, UserRoundX, Workflow } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownGroup, DropdownItem, DropdownLabel, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { askedFor } from "@/lib/file-requests";
import { formatMoney } from "@/lib/money";
import type { FilterField } from "@/lib/outbound-filters";
import { GOALS, MAX_DEPTH, OWN_DETAILS, STEP_INFO, STEP_TYPES, WAITABLE, WEEK, branches, clockText, dayNames, isFork, newId, newStep, payCents, stepProblem, waitLabel, type Step, type StepOf, type StepType } from "@/lib/outbound-workflows";
import { cn } from "@/lib/utils";
import { MessageFields, type Extras, type Template } from "../../message-fields";
import { People } from "../../people-picker";
import { RuleRows, rulesText, type FieldDef } from "../../rule-rows";
import { triggerText, type Names } from "../words";
import { TriggerPick } from "./trigger-pick";

type Named = { id: string; name: string };
export type StepCtx = { names: Names; all: FilterField[]; tags: string[]; owners: Named[]; lists: Named[]; stages: Named[]; apps: Named[]; /** The other workflows. */ flows: Named[]; /** Your own proposal templates. */ offers: Named[]; /** May ask people for money. */ mayCharge: boolean; fields: FieldDef[]; templates: Template[]; extras: Extras; here: Record<string, number>; readOnly: boolean };
const ICON: Record<StepType, LucideIcon> = { goal: SkipForward, dnd: BellOff, meeting: CalendarCheck, proposal: FileSignature, pay: HandCoins, course: GraduationCap, unown: UserRoundX, text: MessageSquare, email: Mail, wait: Clock, wait_reply: MessageSquareReply, until: Hourglass, if: GitBranch, stop: CircleStop, tag: Tag, points: Gauge, deal: Kanban, owner: UserRound, list: ListTree, note: StickyNote, ask: FileInput, todo: ListTodo, call_back: PhoneForwarded, notify: Bell, app: Share2, report: ScanSearch, window: CalendarClock, split: Split, field: TextCursorInput, close: CircleCheck, flow: Workflow };
const GROUPS = ["Message", "Timing", "Update", "Sales and clients", "Your team", "Other apps"] as const;

const nameOf = (rows: Named[], id: string) => rows.find((r) => r.id === id)?.name ?? "someone who left";
const ctxName = (rows: Named[], id: string) => rows.find((r) => r.id === id)?.name ?? "an app that was removed";
/** What "Fill in a detail" can change. */
const details = (c: StepCtx) => [...OWN_DETAILS.map((d) => ({ key: d.key as string, label: d.label as string, type: "text", options: [] as string[] })), ...c.fields];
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
    case "window":
      return `Wait for ${dayNames(s.days).replace(/^E/, "e")}, ${clockText(s.from)} to ${clockText(s.to)}`;
    case "split":
      return `Split: ${s.percent}% to group A, the rest to group B`;
    case "field": {
      const f = details(c).find((x) => x.key === s.key);
      if (!f) return "Fill in a detail that was removed";
      if (f.type === "checkbox") return `Set ${f.label} to ${s.value ? "yes" : "no"}`;
      if (!s.value) return `Clear ${f.label}`;
      return `Set ${f.label} to ${f.type === "date" ? (s.value === "0" ? "that day" : `${s.value} day${s.value === "1" ? "" : "s"} later`) : s.value}`;
    }
    case "close":
      return s.status === "won" ? "Mark their deal won" : `Mark their deal lost${s.reason ? `: ${s.reason}` : ""}`;
    case "flow":
      return `${s.leave ? "Take them out of" : "Start"} ${c.flows.find((f) => f.id === s.workflowId)?.name ?? "a workflow that was deleted"}`;
    case "wait_reply":
      return `Wait up to ${waitLabel(s.minutes)} for a reply`;
    case "until":
      return `Wait up to ${waitLabel(s.minutes)} until ${triggerText({ ...s.on, rules: [] }, c.names).replace(/^./, (x) => x.toLowerCase())}`;
    case "goal":
      return `Skip ahead to here as soon as ${triggerText({ ...s.on, rules: [] }, c.names).replace(/^./, (x) => x.toLowerCase())}`;
    case "dnd":
      return `Stop ${s.channel === "both" ? "emails and texts" : s.channel === "email" ? "emails" : "texts"} to them`;
    case "meeting":
      return s.status === "done" ? "Mark that they showed up to their meeting" : "Mark that they missed their meeting";
    case "proposal":
      return `Make a proposal from ${c.offers.find((o) => o.id === s.templateId)?.name ?? "a template that was deleted"}`;
    case "pay":
      return `Ask for ${formatMoney(payCents(s))}${s.taxable ? " plus tax" : ""}: ${s.what}`;
    case "course": {
      const name = c.names.courses.find((x) => x.id === s.courseId)?.name ?? "a course that was deleted";
      return s.leave ? `End their place in ${name}` : `Give them a place in ${name}`;
    }
    case "unown":
      return "Take them off their owner";
    case "if":
      return s.rules.length ? `If ${rulesText(c.all, s.rules)}` : "Check something";
    case "tag":
      return [s.add && `Add the tag ${s.add}`, s.remove && `${s.add ? "remove" : "Remove"} the tag ${s.remove}`].filter(Boolean).join(", ");
    case "points":
      return s.n > 0 ? `Add ${s.n} to their score` : `Take ${-s.n} off their score`;
    case "deal":
      return `Move or add a deal in ${nameOf(c.stages, s.stageId)}`;
    case "owner":
      return `Give them to ${s.userIds.length > 3 ? `${s.userIds.length} people in turn` : `${s.userIds.map((u) => nameOf(c.owners, u)).join(s.userIds.length === 2 ? " and " : ", ") || "someone"}${s.userIds.length > 1 ? " in turn" : ""}`}`;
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
    case "ask":
      return `Ask for: ${askedFor(s.what).join(", ")}`;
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

const sideLabel = (s: Step, side: "yes" | "no") => (s.type === "if" ? (side === "yes" ? "If so" : "If not") : s.type === "split" ? (side === "yes" ? `Group A, ${s.percent}%` : `Group B, ${100 - s.percent}%`) : s.type === "until" ? (side === "yes" ? "As soon as it happens" : "If it doesn't happen in time") : side === "yes" ? "They reply" : "No reply");

function Menu({ onAdd, level }: { onAdd: (t: StepType) => void; level: number }) {
  // A fork at the deepest level would have nowhere to go.
  const types = STEP_TYPES.filter((t) => (level < MAX_DEPTH || !isFork(t)) && (level === 1 || t !== "goal"));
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

const HELP = "text-[12.5px] leading-5 text-muted-foreground";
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
    case "until":
      return (
        <>
          <TriggerPick id={id} label="Wait until" types={WAITABLE} t={s.on} onType={(on) => set({ ...s, on })} onValue={(value) => set({ ...s, on: { ...s.on, value } })} names={ctx.names} tags={ctx.tags} />
          <Duration id={id} label="For up to" minutes={s.minutes} onChange={(minutes) => set({ ...s, minutes })} />
          <p className="text-[12.5px] leading-5 text-muted-foreground">Counts what happens once they get to this step. If it may have happened already, add Check something before this step.</p>
        </>
      );
    case "goal":
      return (
        <>
          <TriggerPick id={id} label="Skip ahead when" types={GOALS} t={s.on} onType={(on) => set({ ...s, on })} onValue={(value) => set({ ...s, on: { ...s.on, value } })} names={ctx.names} tags={ctx.tags} />
          <Field label="Somebody who gets here without it" htmlFor={`${id}-miss`} className="sm:w-[calc(50%-6px)]">
            <Select id={`${id}-miss`} value={s.miss} onChange={(e) => set({ ...s, miss: e.target.value as "on" | "stop" })}>
              <option value="stop">Stops here</option>
              <option value="on">Carries on</option>
            </Select>
          </Field>
          <p className={HELP}>Everybody at a step above this one jumps here the moment it happens. Messages from this workflow that haven&apos;t gone out yet are canceled.</p>
        </>
      );
    case "dnd":
      return (
        <>
          <Field label="What to stop" htmlFor={`${id}-what`}>
            <Select id={`${id}-what`} value={s.channel} onChange={(e) => set({ ...s, channel: e.target.value as "both" | "email" | "sms" })}>
              <option value="both">Emails and texts</option>
              <option value="email">Emails</option>
              <option value="sms">Texts</option>
            </Select>
          </Field>
          <p className={HELP}>Nobody can write to them that way from Squall after this. To allow it again, change it under Consent on their record. No workflow can do that.</p>
        </>
      );
    case "meeting":
      return (
        <>
          <Field label="Mark it as" htmlFor={`${id}-as`}>
            <Select id={`${id}-as`} value={s.status} onChange={(e) => set({ ...s, status: e.target.value as "done" | "no_show" })}>
              <option value="done">They showed up</option>
              <option value="no_show">They missed it</option>
            </Select>
          </Field>
          <p className={HELP}>Marks their last meeting that has started and isn&apos;t marked yet. Without one, nothing happens.</p>
        </>
      );
    case "proposal":
      return (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {pick("Template", s.templateId, ctx.offers, (templateId) => set({ ...s, templateId }), "Choose a template")}
            <Days id={id} label="Days they can sign it" n={s.days} onChange={(days) => set({ ...s, days })} />
          </div>
          <p className={HELP}>
            {ctx.offers.length ? "Their name and business go in by themselves. If anything else in the template still has to be filled in, no proposal is made. They aren't told by this step, so add an email or a text with {{proposal_link}} after it." : "You have no templates yet. Write a proposal, then choose Save as a template."}{" "}
            <Link href="/outbound/proposals" className="text-foreground underline underline-offset-4">
              Proposals
            </Link>
          </p>
        </>
      );
    case "pay":
      return (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="What it's for" htmlFor={`${id}-for`}>
              <Input id={`${id}-for`} value={s.what} onChange={(e) => set({ ...s, what: e.target.value })} maxLength={120} placeholder="Setup fee" />
            </Field>
            <Field label="Amount before tax" htmlFor={`${id}-amount`}>
              <Input id={`${id}-amount`} inputMode="decimal" value={s.amount} onChange={(e) => set({ ...s, amount: e.target.value })} maxLength={20} placeholder="250.00" />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13.5px]">
            <Checkbox checked={s.taxable} onCheckedChange={(taxable) => set({ ...s, taxable: taxable === true })} /> Add sales tax
          </label>
          <p className={HELP}>{ctx.mayCharge ? "It waits on their client page. They aren't told by this step, so add an email or a text with {{payment_link}} after it. Nobody is asked twice for the same thing while the first request is open." : "Somebody who can take payments has to set this up."}</p>
        </>
      );
    case "course":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="What to do" htmlFor={`${id}-leave`}>
            <Select id={`${id}-leave`} value={s.leave ? "out" : "in"} onChange={(e) => set({ ...s, leave: e.target.value === "out" })}>
              <option value="in">Give them a place in</option>
              <option value="out">End their place in</option>
            </Select>
          </Field>
          {pick("Course", s.courseId, ctx.names.courses, (courseId) => set({ ...s, courseId }), "Choose a course")}
          <p className={cn(HELP, "sm:col-span-2")}>{s.leave ? "Their link stops working. What they did is kept, for when they get their place back." : "They aren't told by this step. Add a message with the course link after it, under Insert a detail."}</p>
        </div>
      );
    case "window":
      return <GoodTime id={id} s={s} set={(v) => set({ ...s, ...v })} />;
    case "split":
      return (
        <>
          <Field label="Group A gets this share, in percent" htmlFor={`${id}-share`}>
            <Share id={`${id}-share`} percent={s.percent} onChange={(percent) => set({ ...s, percent })} />
          </Field>
          <p className="text-[12.5px] leading-5 text-muted-foreground">Each person is put in a group at random. To compare them later, give each group its own tag.</p>
        </>
      );
    case "field":
      return <Detail id={id} s={s} set={(v) => set({ ...s, ...v })} rows={details(ctx)} />;
    case "close":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mark it" htmlFor={`${id}-status`}>
            <Select id={`${id}-status`} value={s.status} onChange={(e) => set({ ...s, status: e.target.value as "won" | "lost" })}>
              <option value="lost">Lost</option>
              <option value="won">Won</option>
            </Select>
          </Field>
          {s.status === "lost" && (
            <Field label="Why" htmlFor={`${id}-why`}>
              <Input id={`${id}-why`} value={s.reason} onChange={(e) => set({ ...s, reason: e.target.value })} placeholder="Never answered" maxLength={200} />
            </Field>
          )}
          <p className="text-[12.5px] leading-5 text-muted-foreground sm:col-span-2">Closes their newest open deal. Without one, nothing happens.</p>
        </div>
      );
    case "flow":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="What to do" htmlFor={`${id}-leave`}>
            <Select id={`${id}-leave`} value={s.leave ? "out" : "in"} onChange={(e) => set({ ...s, leave: e.target.value === "out" })}>
              <option value="in">Start them in</option>
              <option value="out">Take them out of</option>
            </Select>
          </Field>
          {pick("Workflow", s.workflowId, ctx.flows, (workflowId) => set({ ...s, workflowId }), "Choose a workflow")}
          {!s.leave && <p className="text-[12.5px] leading-5 text-muted-foreground sm:col-span-2">The other workflow has to be on. They carry on with this one too.</p>}
        </div>
      );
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
    case "points":
      return <Points id={id} n={s.n} onChange={(n) => set({ ...s, n })} />;
    case "deal":
      return pick("Stage", s.stageId, ctx.stages, (stageId) => set({ ...s, stageId }), "Choose a stage");
    case "owner":
      return (
        <>
          <People id={id} label="Give them to" owners={ctx.owners} picked={s.userIds} onChange={(userIds) => set({ ...s, userIds })} />
          {s.userIds.length > 1 && <p className="text-[12.5px] leading-5 text-muted-foreground">They take turns. Whoever got somebody longest ago is next.</p>}
          <label className="flex items-center gap-2 text-[13.5px]">
            <Checkbox checked={s.free} onCheckedChange={(free) => set({ ...s, free: free === true })} /> Leave prospects alone that already have an owner
          </label>
        </>
      );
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
    case "ask":
      return (
        <Field label="What you need, one thing a line" htmlFor={`${id}-ask`} hint={`It goes on their client page, where they can send it. They aren't told by this step, so add an email or a text with {{portal_link}} after it.`}>
          <Textarea id={`${id}-ask`} rows={3} value={s.what} onChange={(e) => set({ ...s, what: e.target.value })} maxLength={2000} placeholder={"Your logo\nPhotos of your team"} />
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
    case "unown":
      return <p className={HELP}>Nobody has them after this, so anybody who sees every prospect can take them. Their open deals go along.</p>;
    case "stop":
      return null;
  }
}

/** A number of days. Keeps what's typed as it is, like Share. */
function Days({ id, label, n, onChange }: { id: string; label: string; n: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(n));
  return (
    <Field label={label} htmlFor={`${id}-days`}>
      <Input id={`${id}-days`} inputMode="numeric" className="w-24" value={text} onChange={(e) => { setText(e.target.value); const v = Math.round(Number(e.target.value)); if (v >= 1 && v <= 365) onChange(v); }} onBlur={() => setText(String(n))} />
    </Field>
  );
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

/** Keeps what's typed as it is, so clearing the box to type a new number works. */
function Share({ id, percent, onChange }: { id: string; percent: number; onChange: (n: number) => void }) {
  const [n, setN] = useState(String(percent));
  const say = (text: string) => {
    setN(text);
    const v = Math.round(Number(text));
    if (v >= 1 && v <= 99) onChange(v);
  };
  return <Input id={id} inputMode="numeric" className="w-24" value={n} onChange={(e) => say(e.target.value)} onBlur={() => setN(String(percent))} />;
}

function GoodTime({ id, s, set }: { id: string; s: StepOf["window"]; set: (v: Partial<StepOf["window"]>) => void }) {
  return (
    <>
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium">Days</legend>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = s.days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => set({ days: on ? s.days.filter((x) => x !== d) : [...s.days, d] })} className={cn("h-9 min-w-12 rounded-md border border-border px-2.5 text-[13px]", on ? "border-primary bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted-foreground hover:bg-surface-2")}>
                {WEEK[d]}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex gap-3">
        <Field label="From" htmlFor={`${id}-from`}>
          <Input id={`${id}-from`} type="time" className="w-32" value={s.from} onChange={(e) => e.target.value && set({ from: e.target.value })} />
        </Field>
        <Field label="Until" htmlFor={`${id}-to`}>
          <Input id={`${id}-to`} type="time" className="w-32" value={s.to} onChange={(e) => e.target.value && set({ to: e.target.value })} />
        </Field>
      </div>
      <p className="text-[12.5px] leading-5 text-muted-foreground">On their own clock. If it&apos;s already a good time, they carry on right away.</p>
    </>
  );
}

function Detail({ id, s, set, rows }: { id: string; s: StepOf["field"]; set: (v: Partial<StepOf["field"]>) => void; rows: { key: string; label: string; type: string; options: string[] }[] }) {
  const f = rows.find((r) => r.key === s.key);
  const yesNo = f?.type === "checkbox";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="What to fill in" htmlFor={`${id}-key`}>
        <Select id={`${id}-key`} value={s.key} onChange={(e) => set({ key: e.target.value, value: rows.find((r) => r.key === e.target.value)?.type === "date" ? "0" : "" })}>
          <option value="">Choose a detail</option>
          {s.key && !f && <option value={s.key}>Deleted</option>}
          {rows.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      {f && (
        <Field label={f.type === "date" ? "Days from that day" : "With"} htmlFor={`${id}-value`} hint={yesNo ? undefined : f.type === "date" ? "0 is the day it runs, 365 is a year later. Leave it empty to clear the date." : "Leave it empty to clear it."}>
          {yesNo || f.type === "select" ? (
            <Select id={`${id}-value`} value={s.value} onChange={(e) => set({ value: e.target.value })}>
              <option value="">{yesNo ? "No" : "Nothing"}</option>
              {(yesNo ? ["true"] : f.options).map((o) => (
                <option key={o} value={o}>
                  {yesNo ? "Yes" : o}
                </option>
              ))}
            </Select>
          ) : (
            <Input id={`${id}-value`} inputMode={f.type === "text" ? undefined : "numeric"} value={s.value} onChange={(e) => set({ value: e.target.value })} maxLength={f.type === "text" ? 1000 : 12} />
          )}
        </Field>
      )}
    </div>
  );
}

const HOURS = [1, 2, 4, 24, 48, 72, 168];
function Points({ id, n, onChange }: { id: string; n: number; onChange: (n: number) => void }) {
  // Kept here too, so "take off" holds while the number is still empty.
  const [off, setOff] = useState(n < 0);
  const set = (less: boolean, by: number) => onChange(less && by ? -by : by);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="What to do" htmlFor={`${id}-less`}>
        <Select id={`${id}-less`} value={off ? "less" : "more"} onChange={(e) => { setOff(e.target.value === "less"); set(e.target.value === "less", Math.abs(n)); }}>
          <option value="more">Add points</option>
          <option value="less">Take points off</option>
        </Select>
      </Field>
      <Field label="Points" htmlFor={`${id}-points`}>
        <Input id={`${id}-points`} inputMode="numeric" value={n ? Math.abs(n) : ""} onChange={(e) => set(off, Math.min(1000, Number(e.target.value.replace(/\D/g, "")) || 0))} />
      </Field>
      <p className="text-[12.5px] leading-5 text-muted-foreground sm:col-span-2">The score shows how interested somebody is. A smart list or the step Check something can look at it.</p>
    </div>
  );
}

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

"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, MoreHorizontal, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { CLOSE_DATE, SOURCES, TRIGGERS, TRIGGER_INFO, workflowProblem, type Step, type Trigger } from "@/lib/outbound-workflows";
import { useRun } from "@/lib/use-run";
import type { Extras, Template } from "../../message-fields";
import { RuleRows, filterFields, readyRules, type FieldDef } from "../../rule-rows";
import { copyWorkflowAction, deleteWorkflowAction, saveWorkflowAction, switchWorkflowAction } from "../actions";
import { triggerOptions, type Names } from "../words";
import { RunList, type RunRow } from "./run-list";
import { StepList, type StepCtx } from "./steps";

type Named = { id: string; name: string };
type Form = { name: string; trigger: Trigger; steps: Step[]; again: boolean; stopOnReply: boolean; stopOnBooked: boolean };
const OPTION_LABEL = { source: "From", form: "Form", tag: "Tag", outcome: "Result", link: "Link", booking: "Booking page", stage: "Stage", course: "Course", product: "Product", app: "App", date: "Date" } as const;

export function Builder({ id, on, start, here, runs, canEdit, tz, lists, owners, tags, fields, names, templates, extras, sendTo, flows }: { flows: Named[]; id: string | null; on: boolean; start: Form; here: Record<string, number>; runs: RunRow[]; canEdit: boolean; tz: string; lists: Named[]; owners: Named[]; tags: string[]; fields: FieldDef[]; names: Names; templates: Template[]; extras: Extras; sendTo: Named[] }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(start);
  const [saved, setSaved] = useState(id ? JSON.stringify(start) : "");
  const [asking, setAsking] = useState<"off" | "delete" | null>(null);
  const all = filterFields(lists, owners, fields);
  const dirty = JSON.stringify(v) !== saved;
  const problem = workflowProblem(v.steps, v.trigger);
  const set = (p: Partial<Form>) => setV((x) => ({ ...x, ...p }));
  const trigger = (p: Partial<Trigger>) => set({ trigger: { ...v.trigger, ...p } });
  const info = TRIGGER_INFO[v.trigger.type];
  /** Coming round every year means going through again, so that switch stays on. */
  const yearly = !!v.trigger.yearly;
  const options = triggerOptions(v.trigger.type, names, tags);
  const active = runs.filter((r) => r.status === "active").length;

  const save = (then?: (id: string) => void) => {
    const clean = { ...v, trigger: { ...v.trigger, rules: readyRules(all, v.trigger.rules) } };
    run(
      () => saveWorkflowAction({ id: id ?? undefined, ...clean }),
      (r) => {
        setV(clean);
        setSaved(JSON.stringify(clean));
        const newId = (r.data as { id: string }).id;
        if (then) then(newId);
        else if (!id) router.replace(`/outbound/workflows/${newId}`);
      },
    );
  };
  const turn = (to: boolean) => {
    if (!to && active) return setAsking("off");
    const go = (wid: string) => run(() => switchWorkflowAction(wid, to), () => { if (!id) router.replace(`/outbound/workflows/${wid}`); });
    if (to && (dirty || !id)) save(go);
    else go(id!);
  };
  const ctx: StepCtx = { all, tags, owners, lists, stages: names.stages, apps: sendTo, flows, fields, templates, extras, here, readOnly: !canEdit };

  return (
    <>
      <PageHeader
        title={v.name || "New workflow"}
        actions={
          canEdit ? (
            <>
              <label className="mr-2 flex items-center gap-2 text-[13.5px]">
                <Switch checked={on} disabled={pending} onCheckedChange={turn} aria-label="Workflow on" /> {on ? "On" : "Off"}
              </label>
              <Button onClick={() => save()} loading={pending} disabled={!dirty || !v.name.trim()}>
                {dirty ? "Save" : "Saved"}
              </Button>
              {id && (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More">
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    <DropdownItem onSelect={() => run(() => copyWorkflowAction(id), (r) => router.push(`/outbound/workflows/${(r.data as { id: string }).id}`))}>
                      <Copy /> Make a copy
                    </DropdownItem>
                    <DropdownItem onSelect={() => setAsking("delete")}>
                      <Trash2 /> Delete
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              )}
            </>
          ) : (
            <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
          )
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[1.7fr_1fr]">
        <Card>
          <CardHeader title="When this happens" />
          <CardBody className="space-y-3">
            <fieldset disabled={!canEdit} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Start when" htmlFor="wf-trigger">
                  <Select id="wf-trigger" value={v.trigger.type} onChange={(e) => trigger({ type: e.target.value as Trigger["type"], value: e.target.value === "score" ? "50" : "", days: e.target.value === "quiet" ? 7 : undefined, yearly: undefined })}>
                    {TRIGGERS.map((t) => (
                      <option key={t} value={t}>
                        {TRIGGER_INFO[t].label}
                      </option>
                    ))}
                  </Select>
                </Field>
                {info.option === "score" && (
                  <Field label="Score" htmlFor="wf-score">
                    <Input id="wf-score" inputMode="numeric" className="w-24" value={v.trigger.value} onChange={(e) => trigger({ value: e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 5) })} />
                  </Field>
                )}
                {info.option && info.option !== "score" && (
                  <Field label={OPTION_LABEL[info.option]} htmlFor="wf-option">
                    <Select id="wf-option" value={v.trigger.value} onChange={(e) => trigger({ value: e.target.value, ...(e.target.value === CLOSE_DATE ? { yearly: undefined } : {}) })}>
                      <option value="">{info.any}</option>
                      {v.trigger.value && !options.some((o) => o.value === v.trigger.value) && <option value={v.trigger.value}>{info.option === "tag" ? v.trigger.value : "Deleted"}</option>}
                      {options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
              {v.trigger.type === "quiet" && (
                <>
                  <Field label="Days without changing stage" htmlFor="wf-days">
                    <Input id="wf-days" type="number" inputMode="numeric" min={1} max={365} className="w-24" value={v.trigger.days || ""} onChange={(e) => trigger({ days: Math.min(365, Math.max(0, Math.round(Number(e.target.value)))) || 0 })} />
                  </Field>
                  <p className="text-[13px] text-muted-foreground">Deals that are already past this when you turn it on don&apos;t start it. Tick those people on the Prospects page and add them yourself.</p>
                </>
              )}
              {v.trigger.type === "score" && <p className="text-[13px] text-muted-foreground">Starts when somebody goes from below this number to it or past it. Form answers and the step Change their score give points.</p>}
              {v.trigger.type === "date" && <DateRules t={v.trigger} onChange={trigger} onYearly={(yearly) => set({ trigger: { ...v.trigger, yearly }, ...(yearly ? { again: true } : {}) })} own={names.dates.length > 0} />}
              {v.trigger.type === "app" && !names.apps.length && (
                <p className="text-[13px] text-muted-foreground">
                  No app sends you people yet.{" "}
                  <Link href="/outbound/apps" className="text-foreground underline underline-offset-4">
                    Connect one
                  </Link>
                </p>
              )}
              {v.trigger.type === "manual" && <p className="text-[13px] text-muted-foreground">Tick people on the Prospects page and choose Add to a workflow, or add one person from their own page.</p>}
              {v.trigger.type === "added" && v.trigger.value !== SOURCES[0].value && <p className="text-[13px] text-muted-foreground">A CSV import doesn&apos;t start this. After an import, tick the people you want and add them yourself.</p>}
              {v.trigger.rules.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[13px] font-medium">Only if</p>
                  <RuleRows all={all} rules={v.trigger.rules} onChange={(rules) => trigger({ rules })} tags={tags} narrow />
                </div>
              )}
              {canEdit && v.trigger.type !== "manual" && v.trigger.rules.length < 12 && (
                <Button type="button" size="sm" variant="ghost" className="-ml-2" onClick={() => trigger({ rules: [...v.trigger.rules, { field: "stage", op: "is", value: "" }] })}>
                  {v.trigger.rules.length ? "Add another rule" : "Only for some prospects"}
                </Button>
              )}
            </fieldset>
          </CardBody>
          <CardHeader title="Do this" className="border-t" />
          <CardBody>
            <StepList steps={v.steps} onChange={(steps) => set({ steps })} ctx={ctx} level={1} />
          </CardBody>
        </Card>

        <div className="space-y-4">
          {canEdit && on && dirty && <Alert tone="info">People already in this workflow finish the steps they started with. Your changes are for whoever comes next.</Alert>}
          {canEdit && !on && v.steps.length > 0 && problem && <Alert tone="warning" title="Before you turn it on">{problem}.</Alert>}
          <Card>
            <CardHeader title="Settings" />
            <CardBody>
              <fieldset disabled={!canEdit} className="space-y-4">
                <Field label="Name" htmlFor="wf-name">
                  <Input id="wf-name" value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} placeholder="Follow up after a voicemail" />
                </Field>
                {(
                  [
                    ["stopOnReply", "Stop when they answer", "They reply, or you reach them by phone."],
                    ["stopOnBooked", "Stop when they book a meeting", null],
                    ["again", "Allow repeats", yearly ? "Always on for a date that comes round every year." : "The same person can go through again later."],
                  ] as const
                ).map(([k, label, hint]) => (
                  <label key={k} className="flex items-start justify-between gap-4">
                    <span>
                      <span className="block text-[13.5px] font-medium">{label}</span>
                      {hint && <span className="block text-[12.5px] text-muted-foreground">{hint}</span>}
                    </span>
                    <Switch checked={v[k] || (k === "again" && yearly)} disabled={!canEdit || (k === "again" && yearly)} onCheckedChange={(c) => set({ [k]: c })} aria-label={label} />
                  </label>
                ))}
              </fieldset>
              <p className="mt-4 border-t border-border pt-3 text-[12.5px] leading-5 text-muted-foreground">Texts go only to people who clearly said yes, and only during the day where they are. Emails need consent on their record. Anyone else skips that step and carries on.</p>
            </CardBody>
          </Card>
          {id && <RunList runs={runs} workflowId={id} tz={tz} canEdit={canEdit} />}
        </div>
      </div>

      <Dialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <DialogContent size="sm" title={asking === "delete" ? "Delete this workflow?" : "Turn it off?"} description={`${active ? `${active === 1 ? "1 person is" : `${active} people are`} in it now. They're taken out, and nothing still waiting to go out is sent. ` : ""}${asking === "delete" ? "Its history is deleted too." : ""}`}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              variant={asking === "delete" ? "danger" : "primary"}
              loading={pending}
              onClick={() => (asking === "delete" ? run(() => deleteWorkflowAction(id!), () => router.push("/outbound/workflows")) : run(() => switchWorkflowAction(id!, false), () => setAsking(null)))}
            >
              {asking === "delete" ? "Delete workflow" : "Turn off"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** On the day, or some days before or after it, and whether it comes round every year. */
function DateRules({ t, onChange, onYearly, own }: { t: Trigger; onChange: (p: Partial<Trigger>) => void; onYearly: (yearly: boolean) => void; own: boolean }) {
  const [side, setSide] = useState<"on" | "before" | "after">(!t.days ? "on" : t.days < 0 ? "before" : "after");
  const n = Math.abs(t.days ?? 0);
  const say = (days: number, to = side) => onChange({ days: to === "on" ? 0 : to === "before" ? -days : days });
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Start" htmlFor="wf-side">
          <Select id="wf-side" className="w-44" value={side} onChange={(e) => { const to = e.target.value as typeof side; setSide(to); say(n || 7, to); }}>
            <option value="on">On the day</option>
            <option value="before">Days before</option>
            <option value="after">Days after</option>
          </Select>
        </Field>
        {side !== "on" && (
          <Field label="How many days" htmlFor="wf-days">
            <Input id="wf-days" type="number" inputMode="numeric" min={1} max={365} className="w-24" value={n || ""} onChange={(e) => say(Math.min(365, Math.max(0, Math.round(Number(e.target.value)))) || 0)} />
          </Field>
        )}
        {t.value !== CLOSE_DATE && (
          <label className="flex h-9 items-center gap-2 text-[13.5px]">
            <Switch checked={!!t.yearly} onCheckedChange={onYearly} aria-label="Every year" /> Every year
          </label>
        )}
      </div>
      <p className="text-[13px] text-muted-foreground">
        Starts at 9 in the morning, your time.{" "}
        {!own && (
          <>
            For a renewal or a birthday, first{" "}
            <Link href="/outbound/prospects" className="text-foreground underline underline-offset-4">
              add a date field on the Prospects page
            </Link>
            .
          </>
        )}
      </p>
    </>
  );
}

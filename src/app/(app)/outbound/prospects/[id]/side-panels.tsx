"use client";
import type { TaskEvery } from "@/lib/repeats";
import { RepeatSelect } from "@/components/repeat-select";
import { useState } from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { formatInTz } from "@/lib/dates";
import { CONSENT_BASES, CONSENT_INFO, type ConsentBasis } from "@/lib/outbound-filters";
import { localInputToIso } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import { addTaskAction, finishTaskAction, saveCustomAction, setConsentAction, setTagsAction, stopTaskAction } from "../../crm-actions";
import { useRun } from "@/lib/use-run";
import type { FieldDef } from "../../rule-rows";

export function Tags({ id, tags, all, canEdit }: { id: string; tags: string[]; all: string[]; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [v, setV] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <Badge key={t} className="pr-1">
          {t}
          {canEdit && (
            <button type="button" aria-label={`Remove the tag ${t}`} disabled={pending} onClick={() => run(() => setTagsAction(id, [], [t]))} className="relative rounded p-0.5 after:absolute after:-inset-2 hover:bg-border">
              <X className="size-3" />
            </button>
          )}
        </Badge>
      ))}
      {canEdit && (
        <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) run(() => setTagsAction(id, [v], []), () => setV("")); }}>
          <Input aria-label="Add a tag" list="pv-tags" value={v} onChange={(e) => setV(e.target.value)} placeholder="Add a tag" maxLength={40} className="h-7 w-28 text-[13px]" />
          <datalist id="pv-tags">{all.filter((t) => !tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
        </form>
      )}
    </div>
  );
}

export function Todos({ id, tasks, owners, tz, canEdit }: { id: string; tasks: { id: string; title: string; who: string | null; dueAt: string | null; /** "every month" */ repeat: string | null }[]; owners: { id: string; name: string }[]; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [who, setWho] = useState("");
  const [every, setEvery] = useState<TaskEvery | "">("");
  const [now] = useState(() => Date.now());
  return (
    <Card>
      <CardHeader title="To-dos" />
      {tasks.length > 0 && (
        <ul className="divide-y divide-border">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-start gap-3 px-5 py-2.5">
              <Checkbox aria-label={`Done: ${t.title}`} checked={false} disabled={!canEdit || pending} onCheckedChange={() => run(() => finishTaskAction(id, t.id))} className="mt-0.5" />
              <div className="min-w-0 flex-1 text-[13.5px]">
                <p>{t.title}</p>
                {(t.dueAt || t.who) && <p className={cn("text-[12.5px] text-muted-foreground", t.dueAt && Date.parse(t.dueAt) < now && "text-danger")}>{[t.dueAt ? formatInTz(t.dueAt, tz, "EEE MMM d, h:mm a") : null, t.repeat, t.who].filter(Boolean).join(", ")}</p>}
              </div>
              {t.repeat && canEdit && (
                <Button size="sm" variant="ghost" disabled={pending} aria-label={`Stop repeating: ${t.title}`} onClick={() => run(() => stopTaskAction(id, t.id))}>
                  Stop repeating
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <CardBody className={cn("space-y-2", tasks.length > 0 && "border-t border-border")}>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => addTaskAction(id, { title, dueAt: due ? localInputToIso(due, tz) : null, assigneeId: who, repeat: (due && every) || null }), () => { setTitle(""); setDue(""); setEvery(""); }); }}>
            <Input aria-label="New to-do" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Send the case study" maxLength={200} />
            {title && (
              <div className="grid grid-cols-2 gap-2">
                <Input aria-label="Due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
                <Select aria-label="Who does it" value={who} onChange={(e) => setWho(e.target.value)}>
                  <option value="">Me</option>
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
                {due && <RepeatSelect value={every} onChange={setEvery} className="col-span-2" />}
              </div>
            )}
            {title && (
              <Button type="submit" size="sm" loading={pending}>
                Add to-do
              </Button>
            )}
          </form>
        </CardBody>
      )}
    </Card>
  );
}

export function OwnFields({ id, fields, values, canEdit }: { id: string; fields: FieldDef[]; values: Record<string, unknown>; canEdit: boolean }) {
  const { pending, run } = useRun();
  const first = Object.fromEntries(fields.map((f) => [f.key, f.type === "checkbox" ? values[f.key] === true : String(values[f.key] ?? "")]));
  const [v, setV] = useState<Record<string, string | boolean>>(first);
  if (!fields.length) return null;
  const dirty = fields.some((f) => v[f.key] !== first[f.key]);
  return (
    <Card>
      <CardHeader title="Details" />
      <CardBody>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveCustomAction(id, v)); }}>
          {fields.map((f) =>
            f.type === "checkbox" ? (
              <label key={f.id} className="flex items-center gap-2 text-[13.5px]">
                <Checkbox checked={v[f.key] === true} disabled={!canEdit} onCheckedChange={(c) => setV({ ...v, [f.key]: c === true })} /> {f.label}
              </label>
            ) : (
              <Field key={f.id} label={f.label} htmlFor={`cf-${f.key}`}>
                {f.type === "select" ? (
                  <Select id={`cf-${f.key}`} value={String(v[f.key] ?? "")} disabled={!canEdit} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>
                    <option value="">Not set</option>
                    {f.options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </Select>
                ) : (
                  <Input id={`cf-${f.key}`} type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={String(v[f.key] ?? "")} disabled={!canEdit} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
                )}
              </Field>
            ),
          )}
          {dirty && (
            <Button type="submit" size="sm" loading={pending}>
              Save details
            </Button>
          )}
        </form>
      </CardBody>
    </Card>
  );
}

/** Why you may send this person marketing. Without it, nothing automatic goes to them. */
export function Consent({ id, value, canEdit }: { id: string; value: { basis: string; note: string; at: string; dndEmail: boolean; dndSms: boolean }; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  const info = value.basis ? CONSENT_INFO[value.basis as ConsentBasis] : null;
  return (
    <Card>
      <CardHeader
        title="Email and text consent"
        actions={
          canEdit && !editing ? (
            <Button size="sm" variant="ghost" onClick={() => { setV(value); setEditing(true); }}>
              Change
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-3 text-[13.5px]">
        {!editing ? (
          <>
            <p>{info ? info.label : "Not recorded, so nothing automatic goes to them."}</p>
            {info && <p className="text-[12.5px] text-muted-foreground">{[value.note, value.at ? `Since ${value.at}` : null].filter(Boolean).join(". ")}</p>}
            {(value.dndEmail || value.dndSms) && <Badge tone="danger">{value.dndEmail && value.dndSms ? "No emails or texts" : value.dndEmail ? "No emails" : "No texts"}</Badge>}
          </>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => setConsentAction(id, v), () => setEditing(false)); }}>
            <Field label="Why you can message them" htmlFor="cs-basis" hint={v.basis ? CONSENT_INFO[v.basis as ConsentBasis].hint : "Calls are fine without it. Automatic emails and texts aren't."}>
              <Select id="cs-basis" value={v.basis} onChange={(e) => setV({ ...v, basis: e.target.value })}>
                <option value="">Not recorded</option>
                {CONSENT_BASES.map((b) => (
                  <option key={b} value={b}>
                    {CONSENT_INFO[b].label}
                  </option>
                ))}
              </Select>
            </Field>
            {v.basis && (
              <>
                <Field label="How you know" htmlFor="cs-note" required>
                  <Input id="cs-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="Said yes on the Dec 3 call" maxLength={500} />
                </Field>
                <Field label="Date" htmlFor="cs-at">
                  <Input id="cs-at" type="date" value={v.at} onChange={(e) => setV({ ...v, at: e.target.value })} />
                </Field>
              </>
            )}
            <label className="flex items-center gap-2">
              <Checkbox checked={v.dndEmail} onCheckedChange={(c) => setV({ ...v, dndEmail: c === true })} /> They don&apos;t want emails
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={v.dndSms} onCheckedChange={(c) => setV({ ...v, dndSms: c === true })} /> They don&apos;t want texts
            </label>
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={pending}>
                Save consent
              </Button>
              <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  );
}

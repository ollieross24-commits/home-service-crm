"use client";
import { useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { STAGE_INFO, type Stage } from "@/lib/outbound";
import type { ProspectRule } from "@/lib/outbound-filters";
import { formatPhone } from "@/lib/phone";
import { bulkAction } from "../crm-actions";
import { addToWorkflowAction } from "../workflows/actions";
import { BulkMessage } from "../messages/bulk-message";
import type { Extras, Template } from "../message-fields";
import { BatchField, readBatches, type BatchDraft } from "../batch-field";
import { People } from "../people-picker";
import { useRun } from "@/lib/use-run";

export type Row = { id: string; company: string; contactName: string | null; city: string | null; niche: string | null; phone: string | null; local: string | null; stage: string; dnc: boolean; attempts: number; score: number; tags: string[]; owner: string | null };
type Named = { id: string; name: string };
type Pipeline = Named & { stages: Named[] };
type Kind = "message" | "workflow" | "tag" | "untag" | "list" | "owner" | "share" | "deal" | "dnc" | "delete";
const KIND: Record<Kind, { label: string; button: string }> = {
  message: { label: "Send an email or text", button: "Send" },
  workflow: { label: "Add to a workflow", button: "Add" },
  tag: { label: "Add a tag", button: "Add tag" },
  untag: { label: "Remove a tag", button: "Remove tag" },
  list: { label: "Move to a call list", button: "Move" },
  owner: { label: "Change owner", button: "Change owner" },
  share: { label: "Share out between people", button: "Share out" },
  deal: { label: "Add a deal", button: "Add deals" },
  dnc: { label: "Mark do not call", button: "Mark do not call" },
  delete: { label: "Delete", button: "Delete" },
};

export function ProspectTable({ rows, total, audience, lists, owners, tags, pipelines, workflows, canEdit, canDelete, templates, extras, tz }: { templates: Template[]; extras: Extras; tz: string; rows: Row[]; total: number; audience: { q?: string; stage?: string; listId?: string; rules: ProspectRule[] }; lists: Named[]; owners: Named[]; tags: string[]; pipelines: Pipeline[]; workflows: Named[]; canEdit: boolean; canDelete: boolean }) {
  const { pending, run } = useRun();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [everyone, setEveryone] = useState(false);
  const [doing, setDoing] = useState<Kind | null>(null);
  const [value, setValue] = useState("");
  const [batch, setBatch] = useState<BatchDraft | null>(null);
  const [team, setTeam] = useState<string[]>([]);
  const onPage = rows.filter((r) => picked.has(r.id)).length;
  const count = everyone ? total : picked.size;
  const clear = () => { setPicked(new Set()); setEveryone(false); };
  const toggle = (id: string) => {
    setEveryone(false);
    setPicked((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  };
  const apply = () => {
    if (!doing || doing === "message") return;
    const target = everyone ? { audience } : { ids: [...picked] };
    const finish = () => { setDoing(null); clear(); };
    if (doing === "workflow") return run(() => addToWorkflowAction(value, target, batch && readBatches(batch)), finish);
    const [pipelineId, stageId] = value.split("|");
    const change = doing === "tag" || doing === "untag" ? { do: doing, tag: value } : doing === "list" ? { do: doing, listId: value } : doing === "owner" ? { do: doing, ownerId: value } : doing === "share" ? { do: doing, userIds: team } : doing === "deal" ? { do: doing, pipelineId, stageId } : { do: doing };
    run(() => bulkAction(target, change), finish);
  };
  const start = (k: Kind) => { setBatch(null); setValue(k === "deal" && pipelines[0] ? `${pipelines[0].id}|${pipelines[0].stages[0]?.id}` : ""); setDoing(k); };
  const who = `${count} ${count === 1 ? "prospect" : "prospects"}`;

  return (
    <>
      {count > 0 && (
        <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-t-lg border-b border-border bg-primary-soft px-4 py-2 text-[13px] text-primary-soft-foreground" role="region" aria-label="Change several prospects">
          <span className="font-medium tabular-nums">{who} selected</span>
          {!everyone && onPage === rows.length && total > rows.length && (
            <button type="button" className="underline underline-offset-4" onClick={() => setEveryone(true)}>
              Select all {total}
            </button>
          )}
          <button type="button" className="underline underline-offset-4" onClick={clear}>
            Clear
          </button>
          <select aria-label="What to change" value="" onChange={(e) => start(e.target.value as Kind)} className="ml-auto h-8 rounded-md border border-border-strong bg-surface px-2 text-[13px] text-foreground">
            <option value="" disabled>
              Change…
            </option>
            {(Object.keys(KIND) as Kind[]).filter((k) => (k !== "delete" || canDelete) && (k !== "workflow" || workflows.length) && (k !== "share" || owners.length > 1)).map((k) => (
              <option key={k} value={k}>
                {KIND[k].label}
              </option>
            ))}
          </select>
        </div>
      )}
      <Table>
        <THead>
          <TR>
            {canEdit && (
              <TH className="w-8 pr-0">
                <Checkbox aria-label="Select this page" checked={onPage === rows.length ? true : onPage ? "indeterminate" : false} onCheckedChange={(c) => { setEveryone(false); setPicked((s) => { const n = new Set(s); for (const r of rows) if (c) n.add(r.id); else n.delete(r.id); return n; }); }} />
              </TH>
            )}
            <TH>Business</TH>
            <TH>Phone</TH>
            <TH>Their time</TH>
            <TH>Stage</TH>
            <TH>Tags</TH>
            <TH>Owner</TH>
            <TH className="text-right">Tries</TH>
            <TH className="text-right">Score</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((p) => (
            <TR key={p.id} data-state={picked.has(p.id) ? "selected" : undefined} className="data-[state=selected]:bg-primary-soft/50">
              {canEdit && (
                <TD className="w-8 pr-0">
                  <Checkbox aria-label={`Select ${p.company}`} checked={everyone || picked.has(p.id)} onCheckedChange={() => toggle(p.id)} />
                </TD>
              )}
              <TD className="min-w-44">
                <Link href={`/outbound/prospects/${p.id}`} className="font-medium hover:underline">
                  {p.company}
                </Link>
                <p className="text-[12.5px] text-muted-foreground">{[p.contactName, p.city, p.niche].filter(Boolean).join(", ")}</p>
              </TD>
              <TD className="whitespace-nowrap tabular-nums">{p.phone ? formatPhone(p.phone) : "–"}</TD>
              <TD className="whitespace-nowrap text-muted-foreground">{p.local ?? "–"}</TD>
              <TD>{p.dnc ? <Badge tone="danger">Do not call</Badge> : <Badge tone={p.stage === "won" ? "success" : p.stage === "lost" ? "neutral" : "primary"}>{STAGE_INFO[p.stage as Stage]?.label ?? p.stage}</Badge>}</TD>
              <TD>
                <div className="flex max-w-56 flex-wrap gap-1">
                  {p.tags.slice(0, 3).map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                  {p.tags.length > 3 && <span className="text-[12px] text-muted-foreground">+{p.tags.length - 3}</span>}
                </div>
              </TD>
              <TD className="whitespace-nowrap text-muted-foreground">{p.owner ?? "–"}</TD>
              <TD className="text-right tabular-nums">{p.attempts}</TD>
              <TD className="text-right tabular-nums">{p.score}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {doing === "message" && <BulkMessage target={everyone ? { audience } : { ids: [...picked] }} who={who} templates={templates} extras={extras} tz={tz} onClose={() => setDoing(null)} onSent={() => { setDoing(null); clear(); }} />}
      <Dialog open={doing !== null && doing !== "message"} onOpenChange={(o) => !o && setDoing(null)}>
        {doing && doing !== "message" && (
          <DialogContent size="sm" title={KIND[doing].label} description={doing === "delete" ? `This deletes ${who} with their calls, notes and deals. It can't be undone.` : doing === "dnc" ? `The dialer will never offer ${who} again.` : doing === "deal" ? `Adds a deal to each of the ${who} that doesn't have an open one.` : `For ${who}.`}>
            {doing === "share" && (
              <DialogBody>
                <People id="bulk-team" label="Between" owners={owners} picked={team} onChange={setTeam} />
                {team.length > 1 && (
                  <p className="text-[13px] text-muted-foreground">
                    {count % team.length ? `About ${Math.floor(count / team.length)} or ${Math.ceil(count / team.length)}` : count / team.length} each. Their open deals go along.
                  </p>
                )}
              </DialogBody>
            )}
            {doing !== "delete" && doing !== "dnc" && doing !== "share" && (
              <DialogBody>
                <Field label={doing === "tag" || doing === "untag" ? "Tag" : doing === "list" ? "Call list" : doing === "owner" ? "Owner" : doing === "workflow" ? "Workflow" : "Pipeline and stage"} htmlFor="bulk-value">
                  {doing === "tag" ? (
                    <Input id="bulk-value" list="bulk-tags" value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} autoFocus />
                  ) : (
                    <Select id="bulk-value" value={value} onChange={(e) => setValue(e.target.value)}>
                      {doing !== "deal" && <option value="">{doing === "untag" ? "Choose a tag" : doing === "list" ? "No list" : doing === "workflow" ? "Choose a workflow" : "Nobody"}</option>}
                      {doing === "untag" ? tags.map((t) => <option key={t}>{t}</option>) : doing === "deal" ? pipelines.flatMap((p) => p.stages.map((s) => <option key={s.id} value={`${p.id}|${s.id}`}>{`${p.name}: ${s.name}`}</option>)) : (doing === "list" ? lists : doing === "workflow" ? workflows : owners).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </Select>
                  )}
                </Field>
                {doing === "workflow" && count > 1 && <BatchField id="bulk-batch" label="Start them in batches" value={batch} onChange={setBatch} people={count} from={null} tz={tz} />}
                <datalist id="bulk-tags">{tags.map((t) => <option key={t} value={t} />)}</datalist>
              </DialogBody>
            )}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setDoing(null)}>
                Cancel
              </Button>
              <Button variant={doing === "delete" ? "danger" : "primary"} loading={pending} disabled={(doing === "workflow" && !!batch && !readBatches(batch)) || (doing === "share" && team.length < 2) || (doing === "tag" || doing === "untag" || doing === "workflow") && !value.trim()} onClick={apply}>
                {KIND[doing].button}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

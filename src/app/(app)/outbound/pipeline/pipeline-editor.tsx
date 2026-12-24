"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { DEFAULT_STAGES } from "@/lib/outbound";
import { archivePipelineAction, savePipelineAction } from "../crm-actions";
import type { PipelineLite } from "../deal-dialog";
import { useRun } from "@/lib/use-run";

type Role = "contacted" | "meeting" | "proposal";
type S = { id?: string; name: string; color: string; probability: string; role: Role };

export function PipelineEditor({ pipeline, canRemove, onClose }: { pipeline: PipelineLite | null; canRemove: boolean; onClose: () => void }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [name, setName] = useState(pipeline?.name ?? "");
  const [stages, setStages] = useState<S[]>((pipeline?.stages ?? DEFAULT_STAGES).map((s) => ({ ...("id" in s ? { id: s.id } : {}), name: s.name, color: s.color, probability: String(s.probability), role: s.role as Role })));
  const set = (i: number, p: Partial<S>) => setStages((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const swap = (i: number, j: number) => setStages((xs) => { const n = [...xs]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title={pipeline ? "Edit stages" : "New pipeline"} description="Chance is how often a deal at this stage ends up won. It drives the forecast.">
        <DialogBody>
          <Field label="Pipeline name" htmlFor="pl-name" required>
            <Input id="pl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Website projects" maxLength={60} />
          </Field>
          <ol className="space-y-3">
            {stages.map((s, i) => (
              <li key={s.id ?? `new-${i}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-2 sm:grid-cols-[auto_1fr_90px_190px_auto]">
                <input type="color" aria-label={`Colour for ${s.name || "this stage"}`} value={s.color} onChange={(e) => set(i, { color: e.target.value })} className="size-9 cursor-pointer rounded-md border border-border-strong bg-surface p-1" />
                <Input aria-label="Stage name" value={s.name} onChange={(e) => set(i, { name: e.target.value })} maxLength={40} />
                <div className="relative max-sm:col-start-2 max-sm:row-start-2">
                  <Input aria-label="Chance of winning, percent" inputMode="numeric" value={s.probability} onChange={(e) => set(i, { probability: e.target.value.replace(/\D/g, "").slice(0, 3) })} className="pr-7 tabular-nums" />
                  <span className="pointer-events-none absolute right-2.5 top-2 text-[14px] text-muted-foreground">%</span>
                </div>
                <Select aria-label="What this stage means" value={s.role} onChange={(e) => set(i, { role: e.target.value as Role })} className="max-sm:col-start-2 max-sm:row-start-3">
                  <option value="contacted">Still being called</option>
                  <option value="meeting">Meeting booked</option>
                  <option value="proposal">Has a proposal</option>
                </Select>
                <div className="flex max-sm:col-start-3 max-sm:row-start-1">
                  <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => swap(i, i - 1)}>
                    <ArrowUp />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === stages.length - 1} onClick={() => swap(i, i + 1)}>
                    <ArrowDown />
                  </Button>
                  <Button variant="danger-ghost" size="icon-sm" aria-label={`Remove ${s.name || "stage"}`} disabled={stages.length === 1} onClick={() => setStages((xs) => xs.filter((_, j) => j !== i))}>
                    <Trash2 />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <Button variant="secondary" size="sm" disabled={stages.length >= 12} onClick={() => setStages((xs) => [...xs, { name: "", color: "#64748b", probability: "20", role: "meeting" }])}>
            <Plus /> Add stage
          </Button>
        </DialogBody>
        <DialogFooter>
          {pipeline && canRemove && (
            <Button variant="danger-ghost" className="mr-auto" disabled={pending} onClick={() => confirm(`Remove the ${pipeline.name} pipeline?`) && run(() => archivePipelineAction(pipeline.id), () => { onClose(); router.push("/outbound/pipeline"); })}>
              Remove pipeline
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!name.trim() || stages.some((s) => !s.name.trim())} onClick={() => run(() => savePipelineAction({ id: pipeline?.id, name, stages: stages.map((s) => ({ ...s, probability: Math.min(100, Number(s.probability) || 0) })) }), (r) => { onClose(); if (!pipeline) router.push(`/outbound/pipeline?p=${(r.data as { id: string }).id}`); })}>
            Save pipeline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

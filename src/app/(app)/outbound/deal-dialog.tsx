"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { centsToInput } from "@/lib/money";
import { createDealAction, deleteDealAction, moveDealAction, updateDealAction } from "./crm-actions";
import { useRun } from "@/lib/use-run";

export type StageLite = { id: string; name: string; color: string; probability: number; role: string };
export type PipelineLite = { id: string; name: string; stages: StageLite[] };
export type DealLite = { id: string; prospectId: string; name: string; status: string; pipelineId: string; stageId: string; setupFeeCents: number; monthlyCents: number; expectedClose: string | null; lostReason: string | null; ownerId: string | null };

/** Add or edit a deal, move it, or say how it ended. */
export function DealDialog({ deal, prospectId, pipelines, owners, defaultName, onClose }: { deal: DealLite | null; prospectId: string; pipelines: PipelineLite[]; owners: { id: string; name: string }[]; defaultName: string; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState({ name: deal?.name ?? defaultName, setupFee: deal?.setupFeeCents ? centsToInput(deal.setupFeeCents) : "", monthly: deal?.monthlyCents ? centsToInput(deal.monthlyCents) : "", expectedClose: deal?.expectedClose ?? "", ownerId: deal?.ownerId ?? "" });
  const [pipelineId, setPipelineId] = useState(deal?.pipelineId ?? pipelines[0]?.id ?? "");
  const stages = pipelines.find((p) => p.id === pipelineId)?.stages ?? [];
  const [stageId, setStageId] = useState(deal?.stageId ?? stages[0]?.id ?? "");
  const [losing, setLosing] = useState(false);
  const [reason, setReason] = useState("");
  const on = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const save = () =>
    run(async () => {
      if (!deal) return createDealAction(prospectId, { ...v, pipelineId, stageId });
      const r = await updateDealAction(prospectId, deal.id, v);
      if (!r.ok || (stageId === deal.stageId && deal.status === "open")) return r;
      return stageId === deal.stageId ? r : moveDealAction(prospectId, { id: deal.id, stageId });
    }, onClose);
  const close = (status: "won" | "lost" | "open", lostReason?: string) => run(() => moveDealAction(prospectId, { id: deal!.id, status, lostReason }), onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={deal ? "Deal" : "Add a deal"}>
        <DialogBody>
          <Field label="Name" htmlFor="dl-name" required>
            <Input id="dl-name" value={v.name} onChange={on("name")} maxLength={160} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Setup fee" htmlFor="dl-setup">
              <Input id="dl-setup" inputMode="decimal" value={v.setupFee} onChange={on("setupFee")} placeholder="0" />
            </Field>
            <Field label="Per month" htmlFor="dl-monthly">
              <Input id="dl-monthly" inputMode="decimal" value={v.monthly} onChange={on("monthly")} placeholder="0" />
            </Field>
            {!deal && pipelines.length > 1 && (
              <Field label="Pipeline" htmlFor="dl-pipe" className="col-span-2">
                <Select id="dl-pipe" value={pipelineId} onChange={(e) => { setPipelineId(e.target.value); setStageId(pipelines.find((p) => p.id === e.target.value)?.stages[0]?.id ?? ""); }}>
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {stages.length > 0 && (
              <Field label="Stage" htmlFor="dl-stage">
                <Select id="dl-stage" value={stageId} onChange={(e) => setStageId(e.target.value)}>
                  {stages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Should close by" htmlFor="dl-close">
              <Input id="dl-close" type="date" value={v.expectedClose} onChange={on("expectedClose")} />
            </Field>
            <Field label="Owner" htmlFor="dl-owner" className="col-span-2">
              <Select id="dl-owner" value={v.ownerId} onChange={on("ownerId")}>
                <option value="">{deal ? "Nobody" : "Same as the prospect"}</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {deal && !losing && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              {deal.status === "open" ? (
                <>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => close("won")}>
                    Mark won
                  </Button>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => setLosing(true)}>
                    Mark lost
                  </Button>
                </>
              ) : (
                <>
                  <span className="text-[13.5px]">{deal.status === "won" ? "Won" : `Lost: ${deal.lostReason ?? "no reason given"}`}</span>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => close("open")}>
                    Reopen
                  </Button>
                </>
              )}
              <Button size="sm" variant="danger-ghost" className="ml-auto" disabled={pending} onClick={() => confirm("Delete this deal? The prospect stays.") && run(() => deleteDealAction(prospectId, deal.id), onClose)}>
                <Trash2 /> Delete
              </Button>
            </div>
          )}
          {losing && (
            <form className="flex items-end gap-2 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); close("lost", reason); }}>
              <Field label="Why did you lose it?" htmlFor="dl-reason" className="flex-1">
                <Input id="dl-reason" list="dl-reasons" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} autoFocus />
              </Field>
              <datalist id="dl-reasons">{["Price", "Went with someone else", "Bad timing", "Stopped replying", "Not a fit"].map((r) => <option key={r} value={r} />)}</datalist>
              <Button type="submit" variant="danger" loading={pending}>
                Mark lost
              </Button>
            </form>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={pending} disabled={!v.name.trim() || (pipelines.length > 0 && !stageId)}>
            {deal ? "Save deal" : "Add deal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

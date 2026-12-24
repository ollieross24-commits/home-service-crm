"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { addToWorkflowAction, stopRunAction } from "../../workflows/actions";

export type ProspectRun = { id: string; workflowId: string; name: string; status: string; waiting: boolean; dueAt: string; detail: string | null; createdAt: string };

/** The workflows this prospect is in or went through, and adding them to another. */
export function WorkflowsCard({ id, runs, workflows, tz, canEdit }: { id: string; runs: ProspectRun[]; workflows: { id: string; name: string }[]; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [pick, setPick] = useState("");
  const inNow = new Set(runs.filter((r) => r.status === "active").map((r) => r.workflowId));
  const open = workflows.filter((w) => !inNow.has(w.id));
  if (!runs.length && (!canEdit || !workflows.length)) return null;
  return (
    <Card>
      <CardHeader title="Workflows" />
      {runs.length > 0 && (
        <ul className="divide-y divide-border">
          {runs.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[13.5px]">
              <div className="min-w-0">
                <Link href={`/outbound/workflows/${r.workflowId}`} className="font-medium hover:underline">
                  {r.name}
                </Link>
                <p className="text-[12.5px] text-muted-foreground">{r.status === "active" ? (r.waiting ? `Next step ${formatInTz(r.dueAt, tz, "EEE MMM d, h:mm a")}` : r.dueAt > r.createdAt && new Date(r.dueAt) > new Date() ? `Starts ${formatInTz(r.dueAt, tz, "EEE MMM d, h:mm a")}` : "Next step in a moment") : `${r.status === "done" ? "Finished" : r.detail ?? "Stopped"}, started ${formatInTz(r.createdAt, tz, "MMM d")}`}</p>
              </div>
              {canEdit && r.status === "active" && (
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => stopRunAction(r.id, r.workflowId, id))}>
                  Take out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && open.length > 0 && (
        <CardBody className={runs.length ? "border-t border-border" : undefined}>
          <div className="flex gap-2">
            <Select aria-label="Workflow to add them to" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Add to a workflow</option>
              {open.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
            <Button variant="secondary" loading={pending} disabled={!pick} onClick={() => run(() => addToWorkflowAction(pick, { ids: [id] }), () => setPick(""))}>
              Add
            </Button>
          </div>
        </CardBody>
      )}
    </Card>
  );
}

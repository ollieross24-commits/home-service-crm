"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { stopRunAction } from "../actions";

export type RunRow = { id: string; prospectId: string; company: string; status: string; waiting: boolean; dueAt: string; detail: string | null; log: { at: string; text: string }[]; createdAt: string; endedAt: string | null };
export const RUN_STATE: Record<string, { label: string; tone: "primary" | "success" | "neutral" | "danger" }> = { active: { label: "In it", tone: "primary" }, done: { label: "Finished", tone: "success" }, stopped: { label: "Stopped", tone: "neutral" }, failed: { label: "Failed", tone: "danger" } };

/** Who went through, where they are, and what was done for each of them. */
export function RunList({ runs, workflowId, tz, canEdit }: { runs: RunRow[]; workflowId: string; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  return (
    <Card>
      <CardHeader title="Who's been through" />
      {runs.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">Nobody yet.</CardBody>
      ) : (
        <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto">
          {runs.map((r) => (
            <li key={r.id} className="px-5 py-3 text-[13.5px]">
              <div className="flex items-center justify-between gap-3">
                <Link href={`/outbound/prospects/${r.prospectId}`} className="min-w-0 truncate font-medium hover:underline">
                  {r.company}
                </Link>
                <Badge tone={RUN_STATE[r.status]?.tone}>{RUN_STATE[r.status]?.label ?? r.status}</Badge>
              </div>
              <p className="text-[12.5px] text-muted-foreground">{r.status === "active" ? (r.waiting ? `Next step ${formatInTz(r.dueAt, tz, "EEE MMM d, h:mm a")}` : r.dueAt > r.createdAt && new Date(r.dueAt) > new Date() ? `Starts ${formatInTz(r.dueAt, tz, "EEE MMM d, h:mm a")}` : "Next step in a moment") : r.detail ?? `Finished ${formatInTz(r.endedAt ?? r.createdAt, tz, "MMM d, h:mm a")}`}</p>
              <div className="mt-1 flex items-start justify-between gap-3">
                {r.log.length > 0 ? (
                  <details className="min-w-0 flex-1 text-[12.5px]">
                    <summary className="cursor-pointer text-muted-foreground hover:text-foreground">What was done</summary>
                    <ol className="mt-1.5 space-y-1">
                      {r.log.map((l, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{formatInTz(l.at, tz, "MMM d, h:mm a")}</span>
                          <span className="min-w-0">{l.text}</span>
                        </li>
                      ))}
                    </ol>
                  </details>
                ) : (
                  <span />
                )}
                {canEdit && r.status === "active" && (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => stopRunAction(r.id, workflowId, r.prospectId))}>
                    Take out
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, ChevronRight, ClipboardList, Clock, MessageSquare, MessageSquareReply, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { RECIPE, type RecipeKey } from "@/lib/automation-recipes";
import type { StepType } from "@/lib/automation-flow";
import { cancelRunAction, toggleAutomationAction } from "./actions";
import { codeWords } from "@/lib/code-words";

type A = { id: string; recipe: RecipeKey; enabled: boolean; hours: number; version: string; versions: number; steps: { id: string; type: StepType; label: string; summary: string }[] };
type Run = { id: string; name: string; status: string; detail: string | null; channel: string | null; due: string; entityType: string; entityId: string };

const TONE: Record<string, "success" | "warning" | "danger" | "primary" | undefined> = { sent: "success", scheduled: "primary", skipped: undefined, failed: "danger", cancelled: undefined };
const LINK: Record<string, string> = { job: "/jobs/", invoice: "/invoices/", estimate: "/estimates/", lead: "/leads/" };
const ICON: Record<StepType, typeof Bell> = { send_message: MessageSquare, notify_admin: Bell, create_task: ClipboardList, notify_team: Users, delay: Clock, wait_reply: MessageSquareReply };
const TINT: Record<StepType, string> = { send_message: "var(--series-1)", notify_admin: "var(--series-2)", create_task: "var(--series-3)", notify_team: "var(--series-7)", delay: "var(--series-4)", wait_reply: "var(--series-5)" };

export function AutomationsView({ automations, runs, canManage }: { automations: A[]; runs: Run[]; canManage: boolean; reviewLinkSet: boolean }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-2">
        {automations.map((a) => (
          <AutomationCard key={a.id} a={a} canManage={canManage} />
        ))}
      </div>
      <RunHistory runs={runs} canManage={canManage} />
    </div>
  );
}

function AutomationCard({ a, canManage }: { a: A; canManage: boolean }) {
  const r = RECIPE[a.recipe];
  const router = useRouter();
  const [on, setOn] = useState(a.enabled);
  const [pending, start] = useTransition();
  const unit = r.timing === "before" ? "hours before" : "hours after";
  return (
    <Card className={cn("flex flex-col gap-3 p-4 transition-opacity", !on && "opacity-90")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-lead font-semibold">{r.name}</p>
          <p className="text-small text-muted-foreground">
            {r.when} · {a.hours === 0 ? "right away" : `${a.hours} ${unit}`}
          </p>
        </div>
        <Switch
          checked={on}
          disabled={!canManage || pending}
          aria-label={`Turn ${r.name} on`}
          onCheckedChange={(v) => {
            setOn(v);
            start(async () => {
              const x = await toggleAutomationAction(a.id, v);
              if (x.ok) toast.success(x.message);
              else {
                toast.error(x.message);
                setOn(!v);
              }
              router.refresh();
            });
          }}
        />
      </div>
      <ol className="flex flex-wrap items-center gap-1" aria-label="Steps">
        {a.steps.map((s, i) => {
          const Icon = ICON[s.type];
          return (
            <li key={s.id} className="flex items-center gap-1" title={s.summary}>
              {i > 0 && <ChevronRight className="size-3.5 text-subtle-foreground" aria-hidden />}
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2/60 py-0.5 pl-0.5 pr-2 text-caption">
                <span className="grid size-5 place-items-center rounded text-white" style={{ background: TINT[s.type] }}>
                  <Icon className="size-3" aria-hidden />
                </span>
                {s.type === "delay" ? s.summary.replace(/^For /, "Wait ") : s.label}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
        <p className="text-small text-muted-foreground">
          {on ? <span className="font-medium text-success">On</span> : "Off"} · {a.version} live{a.versions > 1 ? ` · ${a.versions} versions` : ""}
        </p>
        <Link href={`/automations/${a.id}`} className={buttonVariants({ variant: "secondary", size: "sm" })} aria-label={`Edit ${r.name}`}>
          {canManage ? "Edit steps" : "View steps"}
        </Link>
      </div>
    </Card>
  );
}

function RunHistory({ runs, canManage }: { runs: Run[]; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader title="History" description="Every planned and finished message, with what actually happened." />
      {runs.length === 0 ? (
        <EmptyState title="Nothing yet" description="Turn an automation on; planned messages show up here." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>When</TH>
              <TH>Automation</TH>
              <TH>For</TH>
              <TH>Result</TH>
              {canManage && <TH className="w-1" />}
            </TR>
          </THead>
          <TBody>
            {runs.map((r) => (
              <TR key={r.id}>
                <TD className="whitespace-nowrap tabular">{r.due}</TD>
                <TD>{r.name}</TD>
                <TD>
                  <Link href={`${LINK[r.entityType] ?? "/"}${r.entityId}`} className="text-primary hover:underline">
                    {codeWords(r.entityType)}
                  </Link>
                </TD>
                <TD>
                  <Badge tone={TONE[r.status]}>{r.status === "sent" && ["notify", "task", "wait"].includes(r.channel ?? "") ? "Done" : codeWords(r.status)}</Badge>
                  {r.detail && <span className="ml-2 text-small text-muted-foreground">{r.detail}</span>}
                </TD>
                {canManage && (
                  <TD>
                    {r.status === "scheduled" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={pending}
                        onClick={() =>
                          start(async () => {
                            const x = await cancelRunAction(r.id);
                            x.ok ? toast.success("Cancelled") : toast.error(x.message);
                            router.refresh();
                          })
                        }
                      >
                        Cancel
                      </Button>
                    )}
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { RECIPE, type RecipeKey } from "@/lib/automation-recipes";
import { cancelRunAction, saveAutomationAction } from "./actions";

type A = { id: string; recipe: RecipeKey; enabled: boolean; hours: number; channel: string; smsTemplate: string; emailSubject: string; emailTemplate: string };
type Run = { id: string; name: string; status: string; detail: string | null; channel: string | null; due: string; entityType: string; entityId: string };

const TONE: Record<string, "success" | "warning" | "danger" | "primary" | undefined> = { sent: "success", scheduled: "primary", skipped: undefined, failed: "danger", cancelled: undefined };
const LINK: Record<string, string> = { job: "/jobs/", invoice: "/invoices/", estimate: "/estimates/", lead: "/leads/" };

export function AutomationsView({ automations, runs, canManage, reviewLinkSet }: { automations: A[]; runs: Run[]; canManage: boolean; reviewLinkSet: boolean }) {
  return (
    <div className="space-y-4">
      {automations.map((a) => (
        <AutomationCard key={a.id} a={a} canManage={canManage} reviewLinkSet={reviewLinkSet} />
      ))}
      <RunHistory runs={runs} canManage={canManage} />
    </div>
  );
}

function AutomationCard({ a, canManage, reviewLinkSet }: { a: A; canManage: boolean; reviewLinkSet: boolean }) {
  const r = RECIPE[a.recipe];
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(a.enabled);
  const unit = r.timing === "before" ? "hours before" : "hours after";
  return (
    <Card>
      <ActionForm action={saveAutomationAction}>
        <input type="hidden" name="id" value={a.id} />
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">{r.name}</p>
            <p className="text-[13px] text-muted-foreground">
              {r.when} · {a.hours === 0 ? "right away" : `${a.hours} ${unit}`} · {a.channel === "sms" ? "text" : a.channel === "email" ? "email" : "text, or email if no mobile"}
            </p>
          </div>
          {a.enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Edit ${r.name}`}>
            <ChevronDown className={open ? "rotate-180" : ""} /> {open ? "Close" : "Edit"}
          </Button>
        </div>
        {open && (
          <CardBody className="space-y-3 border-t border-border">
            <FormError />
            {a.recipe === "review_request" && !reviewLinkSet && (
              <Alert tone="warning">
                Add your Google review link under{" "}
                <Link className="underline" href="/settings/operations">
                  Settings → Operations
                </Link>{" "}
                first — review requests are skipped without it.
              </Alert>
            )}
            {r.promotional && <p className="text-[12.5px] text-muted-foreground">Only sent to customers who haven&apos;t opted out, at most once every 6 months. &ldquo;Reply STOP to opt out&rdquo; is added to texts (Canada&apos;s anti-spam law).</p>}
            <label className="flex items-center gap-2 text-[14px]">
              <Switch name="enabled" checked={on} onCheckedChange={setOn} disabled={!canManage} aria-label={`Turn ${r.name} on`} /> {on ? "On" : "Off"}
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="hours" label={`Send ${unit}`} type="number" min={0} step="0.5" defaultValue={a.hours} disabled={!canManage} />
              <SelectField name="channel" label="Send by" defaultValue={a.channel} disabled={!canManage}>
                <option value="sms_then_email">Text (email if no mobile or opted out)</option>
                <option value="sms">Text only</option>
                <option value="email">Email only</option>
              </SelectField>
            </div>
            <TextAreaField id={`${a.id}-sms`} name="smsTemplate" label="Text message" rows={3} defaultValue={a.smsTemplate} disabled={!canManage} hint={`Fields: ${r.fields.map((f) => `{${f}}`).join(" ")}`} />
            <TextField id={`${a.id}-subject`} name="emailSubject" label="Email subject" defaultValue={a.emailSubject} disabled={!canManage} />
            <TextAreaField id={`${a.id}-email`} name="emailTemplate" label="Email" rows={6} defaultValue={a.emailTemplate} disabled={!canManage} />
            {canManage && (
              <div className="flex justify-end">
                <SubmitButton>Save</SubmitButton>
              </div>
            )}
          </CardBody>
        )}
      </ActionForm>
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
                    {r.entityType}
                  </Link>
                </TD>
                <TD>
                  <Badge tone={TONE[r.status]}>{r.status}</Badge>
                  {r.detail && <span className="ml-2 text-[12.5px] text-muted-foreground">{r.detail}</span>}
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

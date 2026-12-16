"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mail, PhoneCall, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import { centsToInput, formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { OUTCOME_INFO, STAGES, STAGE_INFO, localTimeLabel, type Outcome, type Stage } from "@/lib/outbound";
import { deleteProspectAction, setDncAction, setStageAction, updateProspectAction, type ProspectForm } from "../../actions";
import { LogPanel } from "../../log-panel";
import { ProspectFields } from "../prospect-tools";

const badgeTone = (o: string) => {
  const t = OUTCOME_INFO[o as Outcome]?.tone ?? "muted";
  return t === "muted" ? "neutral" : t;
};

type P = ProspectForm & { id: string; stage: string; dnc: boolean; attempts: number; setupFeeCents: number; monthlyCents: number; lostReason: string | null; nextCallAt: string | null };
type Call = { id: string; outcome: string; note: string | null; who: string | null; at: string; callbackAt: string | null };

export function ProspectView({ p, calls, lists, tz, currency, canEdit }: { p: P; calls: Call[]; lists: { id: string; name: string }[]; tz: string; currency: string; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ProspectForm>(p);
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [setup, setSetup] = useState(p.setupFeeCents ? centsToInput(p.setupFeeCents) : "");
  const [monthly, setMonthly] = useState(p.monthlyCents ? centsToInput(p.monthlyCents) : "");
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string }>, done?: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (done) toast.success(done);
        router.refresh();
      } else toast.error(r.message ?? "That didn't work.");
    });
  const local = localTimeLabel(p.timezone, new Date());

  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-4">
        <Card>
          <CardBody className="space-y-3">
            {p.dnc && <Alert tone="danger">Do not call. The dialer will never offer this number.</Alert>}
            <div className="flex flex-wrap items-center gap-2">
              {p.phone && !p.dnc && (
                <a href={`tel:+1${p.phone}`} className={buttonVariants({ size: "lg" })}>
                  <PhoneCall /> {formatPhone(p.phone)}
                </a>
              )}
              {p.email && (
                <a href={`mailto:${p.email}`} className={buttonVariants({ variant: "secondary", size: "lg" })}>
                  <Mail /> Email
                </a>
              )}
              {local && <Badge>{local} for them</Badge>}
              <Badge tone="primary">{STAGE_INFO[p.stage as Stage]?.label ?? p.stage}</Badge>
              {p.lostReason && <Badge>{p.lostReason}</Badge>}
            </div>
            <p className="text-[13px] text-muted-foreground">
              {p.attempts} {p.attempts === 1 ? "try" : "tries"}
              {p.nextCallAt ? ` · next call ${formatInTz(p.nextCallAt, tz, "EEE MMM d, h:mm a")}` : ""}
            </p>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => { setForm(p); setErrs({}); setMsg(null); setEditing(true); }}>
                  Edit details
                </Button>
                <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => setDncAction(p.id, !p.dnc), p.dnc ? "Removed from do not call" : "Marked do not call")}>
                  {p.dnc ? "Allow calls again" : "Mark do not call"}
                </Button>
                <Button
                  variant="danger-ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    if (confirm(`Delete ${p.company} and its call history?`)) start(async () => { const r = await deleteProspectAction(p.id); if (r.ok) router.push("/outbound/prospects"); else toast.error(r.message ?? "Couldn't delete."); });
                  }}
                >
                  <Trash2 /> Delete
                </Button>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Deal" description="Move it along and set what it's worth." />
          <CardBody className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {STAGES.map((s) => (
                <Button key={s} size="sm" disabled={!canEdit || pending} variant={p.stage === s ? "primary" : "secondary"} onClick={() => run(() => setStageAction(p.id, s, { setupFee: setup || undefined, monthly: monthly || undefined, lostReason: s === "lost" ? "Lost" : undefined }), "Moved")}>
                  {STAGE_INFO[s].label}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Setup fee" htmlFor="d-setup">
                <Input id="d-setup" inputMode="decimal" value={setup} onChange={(e) => setSetup(e.target.value)} disabled={!canEdit} />
              </Field>
              <Field label="Monthly" htmlFor="d-monthly">
                <Input id="d-monthly" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} disabled={!canEdit} />
              </Field>
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] text-muted-foreground">
                {formatMoney(p.monthlyCents, currency, { showCents: false })}/mo · {formatMoney(p.setupFeeCents, currency, { showCents: false })} setup saved
              </p>
              {canEdit && (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => setStageAction(p.id, p.stage as Stage, { setupFee: setup || "0", monthly: monthly || "0", lostReason: p.lostReason ?? undefined }), "Saved")}>
                  Save values
                </Button>
              )}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Call history" />
          {calls.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">No calls yet.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {calls.map((c) => (
                <li key={c.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={badgeTone(c.outcome)}>{OUTCOME_INFO[c.outcome as Outcome]?.label ?? c.outcome}</Badge>
                    <span className="text-[12.5px] text-muted-foreground">
                      {formatInTz(c.at, tz, "EEE MMM d, h:mm a")}
                      {c.who ? ` · ${c.who}` : ""}
                    </span>
                  </div>
                  {c.callbackAt && <p className="mt-1 text-[12.5px] text-muted-foreground">Call back {formatInTz(c.callbackAt, tz, "EEE MMM d, h:mm a")}</p>}
                  {c.note && <p className="mt-1 whitespace-pre-wrap text-[13.5px]">{c.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {canEdit && !p.dnc && (
        <Card className="h-fit">
          <CardHeader title="Log a call" description="Tap Call, then record how it went." />
          <CardBody>
            <LogPanel prospectId={p.id} tz={p.timezone || tz} onLogged={() => router.refresh()} />
          </CardBody>
        </Card>
      )}

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent title="Edit prospect">
          <DialogBody>
            {msg && <Alert tone="danger">{msg}</Alert>}
            <ProspectFields v={form} set={setForm} lists={lists} errs={errs} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await updateProspectAction(p.id, form);
                  if (r.ok) {
                    toast.success("Saved");
                    setEditing(false);
                    router.refresh();
                  } else {
                    setErrs(r.fieldErrors ?? {});
                    setMsg(r.message ?? null);
                  }
                })
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

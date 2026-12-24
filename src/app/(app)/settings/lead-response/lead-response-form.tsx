"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Bell, Phone, PhoneMissed, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { MISSED_DELAYS, MISSED_TEMPLATES, SPEED_DELAYS, SPEED_TEMPLATES, composeMissedText } from "@/lib/lead-response";
import type { ResolvedLeadResponse } from "@/server/domain/lead-response";
import { enableCallEventsAction, saveLeadResponseAction } from "./actions";

type Recent = { id: string; kind: string; status: string; detail: string | null; who: string | null; at: string };
type Unseen = { id: string; name: string; at: string };

const delayLabel = (m: number) => (m === 0 ? "Right away" : m === 1 ? "After 1 minute" : `After ${m} minutes`);
const KIND: Record<string, string> = { speed_to_lead: "Speed to lead", missed_call: "Missed call" };
const SAMPLE_VOICEMAIL = "Hi, I'd like a quote for my place. Could someone call me back? Thanks.";

function Row({ title, hint, on, onChange, disabled, children, icon }: { title: string; hint: string; on: boolean; onChange: (v: boolean) => void; disabled: boolean; children?: React.ReactNode; icon: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-muted-foreground">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium">{title}</p>
          <p className="text-[13px] text-muted-foreground">{hint}</p>
        </div>
        <Switch checked={on} onCheckedChange={onChange} disabled={disabled} aria-label={title} />
      </div>
      {on && <div className="space-y-3 pl-8">{children}</div>}
    </div>
  );
}

export function LeadResponseForm({ initial, canEdit, textingReady, receivingCalls, quoOwn, emailReady, recent, unseen }: { initial: ResolvedLeadResponse; canEdit: boolean; textingReady: boolean; receivingCalls: boolean; quoOwn: boolean; emailReady: boolean; recent: Recent[]; unseen: Unseen[] }) {
  const [c, setC] = useState(initial);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof ResolvedLeadResponse>(k: K, v: Partial<ResolvedLeadResponse[K]>) => setC((p) => ({ ...p, [k]: { ...p[k], ...v } }));
  const save = () =>
    start(async () => {
      setErr(null);
      const r = await saveLeadResponseAction(c);
      if (r.ok) toast.success("Saved");
      else {
        const msg = Object.values(r.fieldErrors ?? {}).flat()[0] ?? r.message ?? "Couldn't save";
        setErr(msg);
        toast.error(`Not saved: ${msg}`);
      }
    });
  const enableCalls = () =>
    start(async () => {
      const r = await enableCallEventsAction();
      if (r.ok) {
        toast.success("Call events are on");
        location.reload();
      } else setErr(r.message ?? "Couldn't turn on call events");
    });
  const preview = composeMissedText({ ...c.missed }, { company: "Your business", transcript: SAMPLE_VOICEMAIL });

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Lead response" description="Never let a new customer wait. These work for every trade, and every text goes out from your Quo number." />
        <CardBody className="space-y-6">
          {!textingReady && (
            <p className="rounded-md bg-surface-2 px-3 py-2 text-[13px]">
              Texts need Quo. <Link href="/settings/integrations" className="text-primary hover:underline">Connect it under Integrations</Link> first, or these will be saved as not sent.
            </p>
          )}

          <Row icon={<Bell className="size-4" />} title="Tell me about every new lead" hint="Text and email you the second someone fills in your form." on={c.alert.sms || c.alert.email} onChange={(v) => set("alert", { sms: v, email: v })} disabled={!canEdit}>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              Text me
              <Switch checked={c.alert.sms} onCheckedChange={(v) => set("alert", { sms: v })} disabled={!canEdit} aria-label="Text me" />
            </label>
            {c.alert.sms && <Input inputMode="tel" placeholder="Your mobile number" value={c.alert.phone} onChange={(e) => set("alert", { phone: e.target.value })} disabled={!canEdit} aria-label="Your mobile number" />}
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              Email me
              <Switch checked={c.alert.email} onCheckedChange={(v) => set("alert", { email: v })} disabled={!canEdit} aria-label="Email me" />
            </label>
            {c.alert.email && <Input type="email" placeholder="you@yourbusiness.com" value={c.alert.emailTo} onChange={(e) => set("alert", { emailTo: e.target.value })} disabled={!canEdit} aria-label="Your email" />}
            {c.alert.email && !emailReady && <p className="text-[12.5px] text-muted-foreground">Email isn&apos;t connected yet, so these are logged but not delivered. Set it up under Integrations.</p>}
          </Row>

          <hr className="border-border" />

          <Row icon={<Zap className="size-4" />} title="Speed to lead" hint="Text a new lead within minutes so you're the first to answer. Leads you type in yourself are never texted." on={c.speed.enabled} onChange={(v) => set("speed", { enabled: v })} disabled={!canEdit}>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ready-made messages">
              {SPEED_TEMPLATES.map((t) => (
                <button key={t.key} type="button" disabled={!canEdit} onClick={() => set("speed", { message: t.body })} className={cn("rounded-full border px-3 py-1 text-[13px] hover:bg-surface-2", c.speed.message === t.body && "border-primary bg-primary/10 text-primary")}>
                  {t.label}
                </button>
              ))}
            </div>
            <Textarea rows={3} value={c.speed.message} onChange={(e) => set("speed", { message: e.target.value })} disabled={!canEdit} aria-label="Text to new leads" maxLength={600} />
            <p className="text-[12.5px] text-muted-foreground">Use {"{first_name}"} and {"{company}"}. Keep it open-ended: it says you got the form, not a price.</p>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              Send it
              <Select value={String(c.speed.delayMinutes)} onChange={(e) => set("speed", { delayMinutes: Number(e.target.value) })} disabled={!canEdit} className="w-44" aria-label="When to send">
                {SPEED_DELAYS.map((m) => (
                  <option key={m} value={m}>{delayLabel(m)}</option>
                ))}
              </Select>
            </label>
          </Row>

          <hr className="border-border" />

          <Row icon={<PhoneMissed className="size-4" />} title="Missed-call text" hint="When a call goes unanswered, text the caller back. If they left a voicemail, Squall reads Quo's transcript and uses it." on={c.missed.enabled} onChange={(v) => set("missed", { enabled: v })} disabled={!canEdit}>
            <p className="text-[12.5px] text-muted-foreground">Does Quo already send its own auto-reply to missed calls? Turn that off in Quo first, or callers get two texts.</p>
            {!receivingCalls && (
              <div className="space-y-2 rounded-md bg-surface-2 px-3 py-2 text-[12.5px]">
                <p>Squall hears about missed calls through Quo, and call events aren&apos;t on yet. Voicemail and Sona transcripts need a Quo Business or Scale plan.</p>
                {quoOwn ? <Button type="button" size="sm" onClick={enableCalls} disabled={pending || !canEdit}>Turn on call events</Button> : <Link href="/settings/integrations" className="text-primary hover:underline">Connect your Quo account under Integrations</Link>}
              </div>
            )}
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ready-made replies">
              <button type="button" disabled={!canEdit} onClick={() => set("missed", { template: "auto" })} className={cn("rounded-full border px-3 py-1 text-[13px] hover:bg-surface-2", c.missed.template === "auto" && "border-primary bg-primary/10 text-primary")}>Pick for me</button>
              {MISSED_TEMPLATES.map((t) => (
                <button key={t.key} type="button" disabled={!canEdit} onClick={() => set("missed", { template: t.key })} className={cn("rounded-full border px-3 py-1 text-[13px] hover:bg-surface-2", c.missed.template === t.key && "border-primary bg-primary/10 text-primary")}>{t.label}</button>
              ))}
              <button type="button" disabled={!canEdit} onClick={() => set("missed", { template: "custom" })} className={cn("rounded-full border px-3 py-1 text-[13px] hover:bg-surface-2", c.missed.template === "custom" && "border-primary bg-primary/10 text-primary")}>Write my own</button>
            </div>
            {c.missed.template === "auto" && <p className="text-[12.5px] text-muted-foreground">Looks for words like quote, cancel, urgent or invoice in the voicemail and picks the matching reply. No voicemail, or no match: the general reply.</p>}
            {c.missed.template === "custom" && (
              <>
                <Textarea rows={3} value={c.missed.custom} onChange={(e) => set("missed", { custom: e.target.value })} disabled={!canEdit} aria-label="Your missed-call text" maxLength={600} placeholder="Hi, it's {company}. Sorry we missed you!" />
                <p className="text-[12.5px] text-muted-foreground">Use {"{company}"}, {"{voicemail}"} (what they said) and {"{summary}"}.</p>
              </>
            )}
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              Use what they said in the voicemail
              <Switch checked={c.missed.useVoicemail} onCheckedChange={(v) => set("missed", { useVoicemail: v })} disabled={!canEdit} aria-label="Use the voicemail" />
            </label>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              Also text callers Sona answered
              <Switch checked={c.missed.alsoAi} onCheckedChange={(v) => set("missed", { alsoAi: v })} disabled={!canEdit} aria-label="Also text callers Sona answered" />
            </label>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              Send it
              <Select value={String(c.missed.delayMinutes)} onChange={(e) => set("missed", { delayMinutes: Number(e.target.value) })} disabled={!canEdit} className="w-44" aria-label="When to send">
                {MISSED_DELAYS.map((m) => (
                  <option key={m} value={m}>{delayLabel(m)}</option>
                ))}
              </Select>
            </label>
            <div className="rounded-md bg-surface-2 px-3 py-2 text-[13px]">
              <p className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground"><Phone className="size-3.5" /> Example, if they said &ldquo;{SAMPLE_VOICEMAIL}&rdquo;</p>
              {preview.text}
            </div>
            <p className="text-[12.5px] text-muted-foreground">Each caller gets one text a day. Nothing is sent if you already texted or called them back, or if it&apos;s one of your own numbers.</p>
          </Row>
        </CardBody>
        {canEdit && (
          <CardFooter className="flex-col items-stretch gap-2">
            {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">Not saved: {err}</p>}
            <Button onClick={save} disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          </CardFooter>
        )}
      </Card>

      {unseen.length > 0 && (
        <Card>
          <CardHeader title="Leads with no record" description="These came in during the last 2 days and Squall has nothing logged for them. That is normal if they arrived before you turned this on. If not, tell us." />
          <CardBody className="divide-y divide-border p-0">
            {unseen.map((u) => (
              <p key={u.id} className="px-4 py-2.5 text-[13.5px]">{u.name}</p>
            ))}
          </CardBody>
        </Card>
      )}

      {recent.length > 0 && (
        <Card>
          <CardHeader title="Recent activity" description="What Squall sent for you, and why it skipped when it didn't." />
          <CardBody className="divide-y divide-border p-0">
            {recent.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px]">
                <div className="min-w-0">
                  <p className="font-medium">{KIND[r.kind] ?? "Lead alert"}{r.who ? `: ${r.who}` : ""}</p>
                  <p className="truncate text-[12.5px] text-muted-foreground">{r.detail ?? (r.status === "pending" ? "Waiting to send" : "")}</p>
                </div>
                <Badge tone={r.status === "sent" ? "success" : r.status === "failed" ? "danger" : "neutral"}>{r.status}</Badge>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

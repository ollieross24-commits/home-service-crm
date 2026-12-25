"use client";
import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useRun } from "@/lib/use-run";
import type { Target } from "@/server/domain/outbound";
import { fixEmailsAction, previewBulkAction, sendBulkAction } from "../message-actions";
import { BatchField, readBatches, type BatchDraft } from "../batch-field";
import { ChannelTabs, MessageFields, WhenField, type Extras, type Template, type Words } from "../message-fields";

type Reach = { ok: number; skipped: { reason: string; n: number }[]; /** Addresses that look misspelled. */ odd: { id: string; company: string; email: string; meant: string }[] };

/** The same email or text to everyone chosen, minus those who can't be messaged. Says who is left out before sending. */
export function BulkMessage({ target, who, templates, extras, tz, onClose, onSent }: { target: Target; who: string; templates: Template[]; extras: Extras; tz: string; onClose: () => void; onSent: () => void }) {
  const { pending, run } = useRun();
  const [name, setName] = useState("");
  const [v, setV] = useState<Words>({ channel: "email", subject: "", body: "" });
  /** null: only one subject. */
  const [second, setSecond] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [batch, setBatch] = useState<BatchDraft | null>(null);
  const [reach, setReach] = useState<Reach | string | null>(null);
  const [checked, setChecked] = useState(0);
  const key = JSON.stringify(target);
  useEffect(() => {
    let live = true;
    void previewBulkAction(JSON.parse(key) as Target, v.channel).then((r) => live && setReach(r.ok ? (r.data as Reach) : (r.message ?? "Couldn't check who can get this.")));
    return () => {
      live = false;
    };
  }, [key, v.channel, checked]);
  const n = reach && typeof reach === "object" ? reach.ok : 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Send an email or text" description={`To ${who}. Each person gets their own message.`}>
        <DialogBody>
          <div className="space-y-2">
            <ChannelTabs value={v.channel} onChange={(channel) => { setReach(null); setV({ ...v, channel }); }} />
            <div className="min-h-10 text-[13px]" aria-live="polite">
              {reach === null ? (
                <p className="text-muted-foreground">Checking who can get this…</p>
              ) : typeof reach === "string" ? (
                <p className="text-danger">{reach}</p>
              ) : (
                <>
                  <p className="font-medium">
                    {reach.ok} will get it{reach.skipped.length ? `, ${reach.skipped.reduce((a, s) => a + s.n, 0)} won't` : ""}
                  </p>
                  {reach.skipped.length > 0 && <p className="text-muted-foreground">{reach.skipped.map((s) => `${s.reason}: ${s.n}`).join(". ")}.</p>}
                  {reach.odd.length > 0 && <Misspelled odd={reach.odd} pending={pending} onFix={() => run(() => fixEmailsAction(reach.odd.map((o) => o.id)), () => { setReach(null); setChecked(checked + 1); })} />}
                </>
              )}
            </div>
          </div>
          <Field label="Name" htmlFor="bm-name" hint="Only you see this.">
            <Input id="bm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="January roofers follow-up" maxLength={100} />
          </Field>
          <MessageFields id="bm" auto v={v} set={setV} templates={templates} extras={extras} rows={6} underSubject={
            second === null ? (
              <Button type="button" size="sm" variant="ghost" className="-ml-2 -mt-1.5" onClick={() => setSecond("")}>
                <Plus /> Try a second subject
              </Button>
            ) : (
              <Field label="Second subject" htmlFor="bm-second" hint="Half of them get this one. You'll see which gets opened more.">
                <div className="flex gap-1.5">
                  <Input id="bm-second" autoFocus value={second} onChange={(e) => setSecond(e.target.value)} maxLength={200} />
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove the second subject" onClick={() => setSecond(null)}>
                    <X />
                  </Button>
                </div>
              </Field>
            )
          } />
          <BatchField id="bm-batch" label="Send in batches" value={batch} onChange={setBatch} people={n} from={at} tz={tz} />
          <p className="text-[12.5px] text-muted-foreground">{v.channel === "email" ? "Your address and a link to stop emails are added at the bottom. Up to 400 go out a day so Gmail doesn't block you; the rest follow the next day." : "“Reply STOP to opt out” is added at the end. Texts only go between 8 AM and 9 PM their time."}</p>
        </DialogBody>
        <DialogFooter className="flex-wrap">
          <WhenField id="bm-at" value={at} onChange={setAt} tz={tz} />
          <Button loading={pending} disabled={!n || (!!batch && !readBatches(batch)) || !name.trim() || !v.body.trim() || (v.channel === "email" && (!v.subject.trim() || second?.trim() === v.subject.trim() || (!!second?.trim() && n < 2)))} onClick={() => run(() => sendBulkAction(target, { ...v, name, subjectB: v.channel === "email" ? second ?? "" : "", sendAt: at, batches: batch && readBatches(batch) }), onSent)}>
            {n ? `${at ? "Schedule for" : "Send to"} ${n}${batch ? " in batches" : ""}` : "Send"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Slips like gmial.com, with what they most likely meant. Changing them is up to the person sending. */
function Misspelled({ odd, pending, onFix }: { odd: Reach["odd"]; pending: boolean; onFix: () => void }) {
  return (
    <div className="mt-2 rounded-md border border-warning/40 bg-warning-soft px-3.5 py-2.5">
      <p className="font-medium">{odd.length === 1 ? "1 address looks misspelled" : `${odd.length} addresses look misspelled`}</p>
      <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
        {odd.map((o) => (
          <li key={o.id}>
            <span className="font-medium">{o.company}</span> <span className="break-words text-muted-foreground">{o.email}, probably {o.meant}</span>
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" variant="secondary" className="mt-2" loading={pending} onClick={onFix}>
        {odd.length === 1 ? "Fix it" : `Fix all ${odd.length}`}
      </Button>
    </div>
  );
}

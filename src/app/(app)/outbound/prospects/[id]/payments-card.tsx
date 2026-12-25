"use client";
import { useState } from "react";
import Link from "next/link";
import { Copy, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { copyText } from "@/lib/copy-text";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import { orderSum } from "@/lib/shop";
import { TAX_RATE_BPS } from "@/lib/tax";
import { useRun } from "@/lib/use-run";
import { ChannelTabs, MessageFields, type Extras, type Template } from "../../message-fields";
import { askToPayAction, sendPayRequestAction } from "../../pay-actions";
import { RequestBadge, RequestMenu, type RequestLite } from "../../pay-request";

type Who = { id: string; company: string; contactName: string; email: string; phone: string; dndEmail: boolean; dndSms: boolean; consentBasis: string };
export type Till = { /** They may ask, and see to it afterwards. */ can: boolean; ready: boolean; chargesTax: boolean; currency: string };

/** Amounts they were asked to pay by link, and asking for another one. */
export function PaymentsCard({ who, requests, till, templates, extras }: { who: Who; requests: RequestLite[]; till: Till; templates: Template[]; extras: Extras }) {
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState<Pick<RequestLite, "id" | "what" | "total" | "url"> | null>(null);
  if (!requests.length && !till.can) return null;
  return (
    <Card>
      <CardHeader
        title="Payments"
        actions={
          till.can ? (
            <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
              <Plus /> Ask for a payment
            </Button>
          ) : undefined
        }
      />
      {requests.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">Send a link they can pay by card, for a deposit or anything else you agreed on.</CardBody>
      ) : (
        <ul className="divide-y divide-border">
          {requests.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-3 pl-5 pr-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium">{r.orderId ? <Link href={`/outbound/shop/orders/${r.orderId}`} className="hover:underline">{r.what}</Link> : r.what}</p>
                <p className="text-[12.5px] text-muted-foreground">{r.when}</p>
              </div>
              <span className="shrink-0 text-[13.5px] tabular-nums">{r.total}</span>
              <RequestBadge status={r.status} />
              {till.can && r.status === "open" ? <RequestMenu r={r} onSend={() => setSending(r)} /> : <span className="w-1" />}
            </li>
          ))}
        </ul>
      )}
      {asking && <AskDialog who={who} till={till} onClose={() => setAsking(false)} onMade={(r) => { setAsking(false); setSending(r); }} />}
      {sending && <SendDialog who={who} r={sending} templates={templates} extras={extras} onClose={() => setSending(null)} />}
    </Card>
  );
}

function AskDialog({ who, till, onClose, onMade }: { who: Who; till: Till; onClose: () => void; onMade: (r: { id: string; what: string; total: string; url: string }) => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState({ what: "", amount: "", taxable: till.chargesTax, note: "" });
  const cents = parseMoneyToCents(v.amount) ?? 0;
  const total = formatMoney(orderSum([{ productId: "", name: v.what, unitCents: cents, quantity: 1, taxBps: v.taxable ? TAX_RATE_BPS : null }], null, 0).totalCents, till.currency);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={`Ask ${who.contactName || who.company} for a payment`} description="You get a link they can pay by card. Nothing is sent yet.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() => askToPayAction({ prospectId: who.id, ...v }), (r) => onMade({ ...(r.data as { id: string; url: string }), what: v.what.trim(), total }));
          }}
        >
          <DialogBody className="space-y-4">
            {!till.ready && (
              <Alert tone="warning">
                Nobody can pay yet. Connect Stripe under <Link href="/settings/billing" className="underline underline-offset-2">Settings, Billing</Link> first.
              </Alert>
            )}
            <Field label="What it's for" htmlFor="ap-what" required hint="They see this, and it goes on their invoice.">
              <Input id="ap-what" autoFocus value={v.what} onChange={(e) => setV({ ...v, what: e.target.value })} maxLength={120} placeholder="Deposit for your new website" />
            </Field>
            <Field label={`Amount (${till.currency.toUpperCase()})`} htmlFor="ap-amount" required>
              <Input id="ap-amount" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} maxLength={12} placeholder="500.00" />
            </Field>
            {till.chargesTax && (
              <label className="flex items-center gap-2 text-[13.5px]">
                <Checkbox checked={v.taxable} onCheckedChange={(o) => setV({ ...v, taxable: o === true })} /> Add {TAX_RATE_BPS / 100}% tax
              </label>
            )}
            <Field label="Note" htmlFor="ap-note" hint="Optional. It shows above the amount.">
              <Textarea id="ap-note" rows={2} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} maxLength={500} />
            </Field>
            {cents > 0 && (
              <p className="flex items-baseline justify-between border-t border-border pt-3 text-[14px]">
                They pay <strong className="text-[17px] font-semibold tabular-nums">{total}</strong>
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending} disabled={v.what.trim().length < 2 || !cents}>
              Make the link
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SendDialog({ who, r, templates, extras, onClose }: { who: Who; r: Pick<RequestLite, "id" | "what" | "total" | "url">; templates: Template[]; extras: Extras; onClose: () => void }) {
  const { pending, run } = useRun();
  const words = {
    email: `Hi {{first_name}},\n\nHere's the link to pay ${r.total} for: ${r.what}. You can pay by card on this page:\n${r.url}\n\nYour receipt comes by email right after.\n\n{{my_name}}\n{{my_company}}`,
    sms: `Hi {{first_name}}, here's the link to pay ${r.total} to {{my_company}} for: ${r.what}. ${r.url}`,
  };
  const first = who.email || !who.phone ? "email" : "sms";
  const [v, setV] = useState<{ channel: "email" | "sms"; subject: string; body: string }>({ channel: first, subject: `Payment: ${r.what}`, body: words[first] });
  const why = v.channel === "email" ? (!who.email ? "There's no email address for them yet." : who.dndEmail ? "They asked not to be emailed." : null) : !who.phone ? "There's no phone number for them yet." : who.dndSms ? "They asked not to be texted." : null;
  const block = why ?? (!who.consentBasis ? "Record why you can message them first, under Email and text consent." : null);
  const done = (res: { data?: unknown }) => {
    const d = res.data as { ok: boolean; error: string | null };
    if (!d.ok) toast.error(`The link works, but the message didn't go out. ${d.error ?? ""} Copy the link and send it yourself.`);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title={`Send the link to ${who.contactName || who.company}`} description={`${r.what}, ${r.total}. The link works until it's paid or you cancel it.`}>
        <DialogBody className="space-y-4">
          <ChannelTabs value={v.channel} onChange={(channel) => setV({ ...v, channel, body: v.body === words[v.channel] ? words[channel] : v.body })} allow={["email", "sms"]} />
          {block ? <Alert tone="info">{block} You can still copy the link and share it yourself.</Alert> : <MessageFields id="ap-msg" ready={false} v={v} set={(n) => setV({ ...n, subject: n.subject ?? "" })} templates={templates} extras={extras} rows={v.channel === "email" ? 10 : 4} />}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" loading={pending} onClick={() => { void copyText(r.url, "Link"); run(() => sendPayRequestAction(r.id, null), done); }}>
            <Copy /> Copy link instead
          </Button>
          {!block && (
            <Button loading={pending} onClick={() => run(() => sendPayRequestAction(r.id, v), done)}>
              <Send /> {v.channel === "email" ? "Send email" : "Send text"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

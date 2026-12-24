"use client";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import type { AffiliateTerms } from "@/lib/affiliates";
import { formatInTz, todayIso } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { useRun } from "@/lib/use-run";
import { addAmountAction, recordPayoutAction, saveAffiliateAction, voidCommissionAction } from "./actions";
import { TermsEditor, fieldsOf } from "./program-form";

function Shell({ title, description, submit, pending, disabled, onSubmit, onClose, children }: { title: string; description?: string; submit: string; pending: boolean; disabled?: boolean; onSubmit: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description={description}>
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
          <DialogBody>{children}</DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending} disabled={disabled}>
              {submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type Person = { id: string; name: string; company: string | null; email: string; phone: string | null; code: string; terms: AffiliateTerms | null; payTo: string | null; note: string | null };

export function AffiliateDialog({ person, programTerms, onClose, onDone }: { person: Person | null; programTerms: AffiliateTerms; onClose: () => void; onDone?: (id: string) => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState({ name: person?.name ?? "", company: person?.company ?? "", email: person?.email ?? "", phone: person?.phone ?? "", code: person?.code ?? "", payTo: person?.payTo ?? "", note: person?.note ?? "" });
  const [own, setOwn] = useState(!!person?.terms);
  const [terms, setTerms] = useState(fieldsOf(person?.terms ?? programTerms));
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  return (
    <Shell
      title={person ? "Edit details" : "Add an affiliate"}
      description={person ? undefined : "Nothing is sent to them. You get a private page to share with them next."}
      submit={person ? "Save" : "Add"}
      pending={pending}
      disabled={!v.name.trim() || !v.email.trim()}
      onClose={onClose}
      onSubmit={() => run(() => saveAffiliateAction({ ...(person ? { id: person.id } : {}), ...v, terms: own ? terms : null }), (r) => { onClose(); onDone?.((r.data as { id: string }).id); })}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="af-name" required>
          <Input id="af-name" value={v.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} />
        </Field>
        <Field label="Email" htmlFor="af-email" required>
          <Input id="af-email" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label="Company" htmlFor="af-co">
          <Input id="af-co" value={v.company} onChange={(e) => set({ company: e.target.value })} maxLength={120} />
        </Field>
        <Field label="Phone" htmlFor="af-ph">
          <Input id="af-ph" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={40} />
        </Field>
      </div>
      <Field label="End of their link" htmlFor="af-code" hint={person ? "Changing it breaks the links they already shared." : "Leave it blank to use their name."}>
        <Input id="af-code" value={v.code} onChange={(e) => set({ code: e.target.value })} placeholder="sam-lee" maxLength={40} autoCapitalize="none" spellCheck={false} />
      </Field>
      <Field label="How they get paid" htmlFor="af-pay">
        <Input id="af-pay" value={v.payTo} onChange={(e) => set({ payTo: e.target.value })} placeholder="Interac to sam@example.com" maxLength={200} />
      </Field>
      <label className="flex items-center gap-2.5 text-[13.5px]">
        <Checkbox checked={own} onCheckedChange={(x) => setOwn(x === true)} /> Give them their own deal
      </label>
      {own && <TermsEditor prefix="af" value={terms} onChange={setTerms} />}
      <Field label="Note to yourself" htmlFor="af-note">
        <Textarea id="af-note" rows={2} value={v.note} onChange={(e) => set({ note: e.target.value })} maxLength={1000} />
      </Field>
    </Shell>
  );
}

const cad = (c: number) => formatMoney(c, "CAD");

export type Owed = { id: string; name: string; due: number; payTo: string | null; payToChangedAt: string | null };

/** Squall never sends the money, so this says plainly that the paying happens somewhere else. */
export function PayDialog({ who, tz, onClose }: { who: Owed; tz: string; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState({ paidOn: todayIso(tz), method: "Interac e-Transfer", reference: "" });
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  return (
    <Shell
      title={`Pay ${who.name} ${cad(who.due)}`}
      description="Send the money yourself first, then record it here. Squall doesn't move any money."
      submit="Record payout"
      pending={pending}
      onClose={onClose}
      onSubmit={() => run(() => recordPayoutAction({ affiliateId: who.id, cents: who.due, ...v }), onClose)}
    >
      {who.payToChangedAt && (
        <Alert tone="warning" title={`They changed this on ${formatInTz(who.payToChangedAt, tz, "MMMM d")}`}>
          Call or write to them before you pay, in case it wasn&apos;t them.
        </Alert>
      )}
      <div className="rounded-md bg-surface-2 px-3.5 py-2.5 text-[14px]">
        <p className="text-[12.5px] text-muted-foreground">Pay to</p>
        <p className="break-words">{who.payTo ?? "They haven't said. Ask them, or let them fill it in on their page."}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Day you paid" htmlFor="po-day" required>
          <Input id="po-day" type="date" value={v.paidOn} onChange={(e) => set({ paidOn: e.target.value })} />
        </Field>
        <Field label="How" htmlFor="po-how">
          <Input id="po-how" value={v.method} onChange={(e) => set({ method: e.target.value })} maxLength={60} />
        </Field>
      </div>
      <Field label="Reference" htmlFor="po-ref" hint="A confirmation number, if you got one. Only you see it.">
        <Input id="po-ref" value={v.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={120} />
      </Field>
    </Shell>
  );
}

export function AmountDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { pending, run } = useRun();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  return (
    <Shell title="Add an amount" description={`For a bonus, or a client who pays you outside Squall. It's owed to ${name} right away.`} submit="Add amount" pending={pending} disabled={!amount.trim() || !note.trim()} onClose={onClose} onSubmit={() => run(() => addAmountAction({ affiliateId: id, amount, note }), onClose)}>
      <Field label="Amount" htmlFor="am-amt" required hint="Start with a minus to take money off.">
        <Input id="am-amt" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="50" className="tabular-nums" />
      </Field>
      <Field label="What it's for" htmlFor="am-note" required>
        <Input id="am-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      </Field>
    </Shell>
  );
}

export function CancelDialog({ id, what, onClose }: { id: string; what: string; onClose: () => void }) {
  const { pending, run } = useRun();
  const [reason, setReason] = useState("");
  return (
    <Shell title={`Cancel ${what}?`} description="It comes off what you owe. You can bring it back later." submit="Cancel commission" pending={pending} onClose={onClose} onSubmit={() => run(() => voidCommissionAction(id, reason), onClose)}>
      <Field label="Why" htmlFor="cc-why" hint="Only you see this.">
        <Input id="cc-why" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </Field>
    </Shell>
  );
}

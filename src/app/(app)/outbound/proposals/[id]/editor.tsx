"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Copy, FileText, MoreHorizontal, Plus, Printer, Send, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { ProposalDocument, SignatureBlock, type ProposalDoc } from "@/components/crm/proposal-document";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { Checkbox, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/switch";
import { formatInTz } from "@/lib/dates";
import { centsToInput, formatMoney, parseMoneyToCents } from "@/lib/money";
import { newId } from "@/lib/outbound-workflows";
import { STATUS_LABEL, dueAtSigning, newItem, proposalProblem, proposalTotals, shownStatus, type ProposalBody, type ProposalItem, type ProposalPay } from "@/lib/proposals";
import { useRun } from "@/lib/use-run";
import { ChannelTabs, MessageFields, type Extras, type Template } from "../../message-fields";
import { copyProposalAction, deleteProposalAction, deleteProposalTemplateAction, invoiceProposalAction, saveProposalAction, saveProposalTemplateAction, sendProposalAction, withdrawProposalAction } from "../actions";

type Draft = { title: string; body: ProposalBody; validUntil: string };
type Prospect = { id: string; company: string; contactName: string | null; email: string | null; phone: string | null; dndEmail: boolean; dndSms: boolean; consentBasis: string };
type Props = {
  id: string | null; number: number | null; status: string; today: string; url: string | null; canEdit: boolean; canInvoice: boolean; currency: string; start: Draft; prospect: Prospect | null; company: string; owner: string | null; openSend: boolean; date: string | null;
  org: ProposalDoc["org"]; taxes: { name: string; bps: number }[]; templates: Template[]; extras: Extras;
  history: { sent: string | null; opened: string | null; last: string | null; opens: number; closed: string | null; reason: string | null };
  signed: { chosen: string[]; name: string; image: string | null; when: string; ip: string | null } | null;
  invoice: { id: string; number: number; status: string; due: number; now: number; left: number; paid: number } | null;
  canCharge: boolean;
};
const copyText = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error(`Couldn't copy it. Here it is: ${text}`));

export function ProposalEditor(p: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(p.start);
  const [saved, setSaved] = useState(p.id ? JSON.stringify(p.start) : "");
  const [asking, setAsking] = useState<"send" | "template" | "delete" | null>(p.openSend ? "send" : null);
  const [extras, setExtras] = useState<string[]>([]);
  const set = (x: Partial<Draft>) => setV((o) => ({ ...o, ...x }));
  const body = (x: Partial<ProposalBody>) => setV((o) => ({ ...o, body: { ...o.body, ...x } }));
  const dirty = JSON.stringify(v) !== saved;
  const locked = p.status === "signed" || !p.canEdit || !p.prospect;
  const problem = proposalProblem(v);
  const shown = shownStatus({ status: p.status, validUntil: v.validUntil || null, firstOpenedAt: p.history.opened }, p.today);
  const day = (d: string) => formatInTz(new Date(`${d}T12:00:00Z`), "UTC", "MMMM d, yyyy");
  const h = p.history;

  const save = (then?: (id: string) => void) =>
    run(
      () => saveProposalAction({ id: p.id ?? undefined, prospectId: p.prospect!.id, ...v }),
      (r) => {
        setSaved(JSON.stringify(v));
        const id = (r.data as { id: string }).id;
        if (!p.id) router.replace(`/outbound/proposals/${id}${then ? "?send=1" : ""}`);
        then?.(id);
      },
    );

  const doc: ProposalDoc = { number: p.number, title: v.title, body: v.body, company: p.company, contactName: p.prospect?.contactName ?? null, owner: p.owner, date: p.date, validUntil: p.status !== "signed" && v.validUntil ? day(v.validUntil) : null, org: p.org };
  const story = [
    h.sent && `Sent ${h.sent}`,
    h.opened && (h.opens > 1 && h.last ? `opened ${h.opens} times, last on ${h.last}` : `opened ${h.opened}`),
    h.closed && p.status !== "sent" && `${STATUS_LABEL[p.status as "signed"].label.toLowerCase()} ${h.closed}`,
  ].filter(Boolean).join(", ");

  return (
    <>
      <PageHeader
        title={v.title || "Untitled proposal"}
        description={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Badge tone={STATUS_LABEL[shown].tone}>{STATUS_LABEL[shown].label}</Badge>
            {p.prospect ? (
              <Link href={`/outbound/prospects/${p.prospect.id}`} className="underline underline-offset-4 hover:text-foreground">
                {p.company}
              </Link>
            ) : (
              p.company
            )}
            {story && <span>{story}</span>}
          </span>
        }
        actions={
          p.canEdit ? (
            <>
              {!locked && (
                <Button variant="secondary" onClick={() => save()} loading={pending} disabled={!dirty || !v.title.trim()}>
                  {dirty ? "Save" : "Saved"}
                </Button>
              )}
              {!locked && (
                <Button disabled={pending || Boolean(problem)} onClick={() => (dirty || !p.id ? save(() => { if (p.id) setAsking("send"); }) : setAsking("send"))}>
                  <Send /> {p.status === "sent" ? "Send again" : "Send"}
                </Button>
              )}
              {p.id && (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More">
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    {(p.status === "sent" || p.status === "signed") && p.url && (
                      <DropdownItem onSelect={() => void copyText(p.url!, "Link")}>
                        <Copy /> Copy their link
                      </DropdownItem>
                    )}
                    {p.status === "signed" && p.url && (
                      <DropdownItem onSelect={() => window.open(p.url!, "_blank", "noopener")}>
                        <Printer /> Open to print or save
                      </DropdownItem>
                    )}
                    <DropdownItem onSelect={() => setAsking("template")}>
                      <FileText /> Save as a template
                    </DropdownItem>
                    {p.prospect && (
                      <DropdownItem onSelect={() => run(() => copyProposalAction(p.id!), (r) => router.push(`/outbound/proposals/${(r.data as { id: string }).id}`))}>
                        <Copy /> Make a copy
                      </DropdownItem>
                    )}
                    {p.status === "sent" && (
                      <DropdownItem onSelect={() => run(() => withdrawProposalAction(p.id!))}>
                        <Undo2 /> Take it back
                      </DropdownItem>
                    )}
                    {p.status !== "signed" && (
                      <DropdownItem onSelect={() => setAsking("delete")}>
                        <Trash2 /> Delete
                      </DropdownItem>
                    )}
                  </DropdownContent>
                </Dropdown>
              )}
            </>
          ) : undefined
        }
      />

      {p.status === "declined" && (
        <Alert tone="warning" title="They turned it down" className="mb-4">
          {h.reason ? `They said: "${h.reason}"` : "They didn't say why."} Change it and send it again, or make a copy.
        </Alert>
      )}
      {p.status === "sent" && !locked && dirty && <Alert className="mb-4">They can already open this. What you save here is what they see from then on.</Alert>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        {p.signed ? (
          <SignedCard {...p} signed={p.signed} pending={pending} run={run} />
        ) : (
          <Card>
            <Tabs defaultValue="words">
              <TabsList className="px-3 pt-1">
                <TabsTrigger value="words">Words</TabsTrigger>
                <TabsTrigger value="price">Price</TabsTrigger>
                <TabsTrigger value="terms">Terms</TabsTrigger>
              </TabsList>
              <CardBody>
                {!locked && problem && <Alert tone="warning" className="mb-4">{problem} before you send it.</Alert>}
                <fieldset disabled={locked} className="min-w-0">
                  <TabsContent value="words" className="space-y-4">
                    <Field label="Title" htmlFor="pp-title">
                      <Input id="pp-title" value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={160} />
                    </Field>
                    <Sections rows={v.body.sections} onChange={(sections) => body({ sections })} />
                  </TabsContent>
                  <TabsContent value="price" className="space-y-6">
                    <Items title="One time" rows={v.body.items.filter((i) => !i.monthly)} add={() => body({ items: [...v.body.items, newItem(false)] })} all={v.body.items} onChange={(items) => body({ items })} />
                    <Items title="Every month" rows={v.body.items.filter((i) => i.monthly)} add={() => body({ items: [...v.body.items, newItem(true)] })} all={v.body.items} onChange={(items) => body({ items })} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Tax" htmlFor="pp-tax">
                        <Select id="pp-tax" value={`${v.body.taxBps}|${v.body.taxName}`} onChange={(e) => { const [bps, ...name] = e.target.value.split("|"); body({ taxBps: Number(bps), taxName: name.join("|") }); }}>
                          <option value="0|">No tax</option>
                          {[...p.taxes, ...(v.body.taxBps && !p.taxes.some((t) => t.bps === v.body.taxBps && t.name === v.body.taxName) ? [{ name: v.body.taxName, bps: v.body.taxBps }] : [])].map((t) => (
                            <option key={`${t.bps}|${t.name}`} value={`${t.bps}|${t.name}`}>
                              {t.name || "Tax"} ({t.bps / 100}%)
                            </option>
                          ))}
                        </Select>
                      </Field>
                      {v.body.items.some((i) => i.monthly) && (
                        <Field label="Shortest term" htmlFor="pp-months">
                          <Select id="pp-months" value={v.body.months} onChange={(e) => body({ months: Number(e.target.value) })}>
                            <option value={0}>Month to month</option>
                            {[...new Set([1, 3, 6, 12, 24, v.body.months].filter(Boolean))].sort((a, b) => a - b).map((n) => (
                              <option key={n} value={n}>
                                {n} {n === 1 ? "month" : "months"}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      )}
                    </div>
                    <PayAtSigning body={v.body} chosen={extras} currency={p.currency} canCharge={p.canCharge} canInvoice={p.canInvoice} onChange={(pay) => body({ pay })} />
                  </TabsContent>
                  <TabsContent value="terms" className="space-y-4">
                    <Field label="They can sign until" htmlFor="pp-until" hint="Leave empty for no last day.">
                      <Input id="pp-until" type="date" min={p.today} value={v.validUntil} onChange={(e) => set({ validUntil: e.target.value })} className="w-44" />
                    </Field>
                    <Field label="Terms" htmlFor="pp-terms" hint="Start a line with ## for a heading or - for a list. The ready-made terms are a starting point, so have someone who knows contracts read yours.">
                      <Textarea id="pp-terms" rows={18} value={v.body.terms} onChange={(e) => body({ terms: e.target.value })} maxLength={20_000} />
                    </Field>
                  </TabsContent>
                </fieldset>
              </CardBody>
            </Tabs>
          </Card>
        )}
        <div className="max-h-[82dvh] overflow-auto rounded-lg lg:sticky lg:top-20" aria-label="What they see" role="region" tabIndex={0}>
          <ProposalDocument doc={doc} chosen={p.signed?.chosen ?? extras} onChoose={p.signed ? undefined : (id, on) => setExtras((c) => (on ? [...c, id] : c.filter((x) => x !== id)))}>
            {p.signed && <SignatureBlock name={p.signed.name} image={p.signed.image} when={p.signed.when} note={p.signed.ip ? `From address ${p.signed.ip}` : undefined} />}
          </ProposalDocument>
        </div>
      </div>

      {asking === "send" && p.prospect && p.url && <SendDialog {...p} prospect={p.prospect} url={p.url} title={v.title} onClose={() => setAsking(null)} />}
      {asking === "template" && <TemplateDialog title={v.title} body={v.body} company={p.company} first={p.prospect?.contactName?.split(" ")[0] ?? null} onClose={() => setAsking(null)} />}
      <Dialog open={asking === "delete"} onOpenChange={(o) => !o && setAsking(null)}>
        <DialogContent size="sm" title="Delete this proposal?" description={p.status === "sent" ? "Their link stops working." : "It can't be brought back."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deleteProposalAction(p.id!), () => router.push("/outbound/proposals"))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RowMenu({ label, up, down, remove }: { label: string; up?: () => void; down?: () => void; remove: () => void }) {
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label}>
          <MoreHorizontal />
        </Button>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownItem disabled={!up} onSelect={up}>
          <ArrowUp /> Move up
        </DropdownItem>
        <DropdownItem disabled={!down} onSelect={down}>
          <ArrowDown /> Move down
        </DropdownItem>
        <DropdownItem onSelect={remove}>
          <Trash2 /> Delete
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}

function Sections({ rows, onChange }: { rows: ProposalBody["sections"]; onChange: (r: ProposalBody["sections"]) => void }) {
  const swap = (i: number, by: number) => {
    const n = [...rows];
    [n[i], n[i + by]] = [n[i + by], n[i]];
    onChange(n);
  };
  const edit = (id: string, x: Partial<ProposalBody["sections"][number]>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...x } : r)));
  return (
    <div className="space-y-4">
      {rows.map((s, i) => (
        <div key={s.id} className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Input aria-label={`Heading of section ${i + 1}`} value={s.heading} onChange={(e) => edit(s.id, { heading: e.target.value })} maxLength={120} placeholder="Heading" className="font-medium" />
            <RowMenu label={`Change section ${i + 1}`} up={i ? () => swap(i, -1) : undefined} down={i < rows.length - 1 ? () => swap(i, 1) : undefined} remove={() => onChange(rows.filter((r) => r.id !== s.id))} />
          </div>
          <Textarea aria-label={`Text of section ${i + 1}`} rows={Math.min(9, Math.max(3, s.text.split("\n").length + 1))} value={s.text} onChange={(e) => edit(s.id, { text: e.target.value })} maxLength={6000} />
        </div>
      ))}
      <Button type="button" size="sm" variant="secondary" disabled={rows.length >= 20} onClick={() => onChange([...rows, { id: newId(), heading: "", text: "" }])}>
        <Plus /> Add a section
      </Button>
    </div>
  );
}

/** What they pay right after they sign. Most of the time that's a deposit. */
function PayAtSigning({ body: b, chosen, currency, canCharge, canInvoice, onChange }: { body: ProposalBody; chosen: string[]; currency: string; canCharge: boolean; canInvoice: boolean; onChange: (p: ProposalPay) => void }) {
  const pay = b.pay ?? { percent: 0, firstMonth: false };
  const once = b.items.some((i) => !i.monthly);
  const monthly = b.items.some((i) => i.monthly);
  if (!once && !monthly) return null;
  const due = dueAtSigning(b, chosen);
  return (
    <section className="space-y-3 border-t border-border pt-5">
      <h3 className="text-[13.5px] font-medium">Paid when they sign</h3>
      {once && (
        <Select aria-label="How much of the one-time price" disabled={!canInvoice} value={pay.percent} onChange={(e) => onChange({ ...pay, percent: Number(e.target.value) })}>
          <option value={0}>Nothing of the one-time price yet</option>
          {[...new Set([10, 20, 25, 30, 40, 50, 75, pay.percent || 50])].filter((n) => n < 100).sort((x, y) => x - y).map((n) => (
            <option key={n} value={n}>
              {n}% of the one-time price
            </option>
          ))}
          <option value={100}>All of the one-time price</option>
        </Select>
      )}
      {monthly && (
        <label className="flex items-center gap-2 text-[13.5px]">
          <Checkbox checked={pay.firstMonth} disabled={!canInvoice} onCheckedChange={(o) => onChange({ ...pay, firstMonth: o === true })} /> The first month
        </label>
      )}
      <p className="text-[13px] leading-5 text-muted-foreground">
        {due.now > 0
          ? `They pay ${formatMoney(due.now, currency)} by card right after signing.${due.total > due.now ? ` The other ${formatMoney(due.total - due.now, currency)} stays on their invoice.` : ""} Squall makes the customer and the invoice for you.`
          : "They sign, and you make the invoice yourself afterwards."}
      </p>
      {!canInvoice && <p className="text-[13px] leading-5 text-muted-foreground">Someone who can make invoices chooses this, here or in a template you start from.</p>}
      {due.now > 0 && !canCharge && (
        <Alert tone="warning">
          Cards aren&apos;t set up yet, so they&apos;ll see the invoice and your other ways to pay. Connect Stripe under{" "}
          <Link href="/settings/billing" className="underline underline-offset-4">
            Settings, Billing
          </Link>
          .
        </Alert>
      )}
    </section>
  );
}

function Items({ title, rows, all, add, onChange }: { title: string; rows: ProposalItem[]; all: ProposalItem[]; add: () => void; onChange: (r: ProposalItem[]) => void }) {
  const edit = (id: string, x: Partial<ProposalItem>) => onChange(all.map((r) => (r.id === id ? { ...r, ...x } : r)));
  const swap = (a: ProposalItem, b: ProposalItem) => onChange(all.map((r) => (r.id === a.id ? b : r.id === b.id ? a : r)));
  return (
    <section>
      <h3 className="mb-2 text-[13.5px] font-medium">{title}</h3>
      <ul className="space-y-3">
        {rows.map((i, n) => (
          <li key={i.id} className="space-y-2 rounded-md border border-border p-3">
            <div className="flex items-center gap-1.5">
              <Input aria-label={`${title}, line ${n + 1}, name`} value={i.name} onChange={(e) => edit(i.id, { name: e.target.value })} maxLength={160} placeholder="What it is" />
              <RowMenu label={`Change ${i.name || `line ${n + 1}`}`} up={n ? () => swap(i, rows[n - 1]) : undefined} down={n < rows.length - 1 ? () => swap(i, rows[n + 1]) : undefined} remove={() => onChange(all.filter((r) => r.id !== i.id))} />
            </div>
            <Textarea aria-label={`${title}, line ${n + 1}, details`} rows={2} value={i.details} onChange={(e) => edit(i.id, { details: e.target.value })} maxLength={1000} placeholder="Details (optional)" />
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Input aria-label={`${title}, line ${n + 1}, quantity`} type="number" min={1} max={1000} className="w-18" value={i.quantity} onChange={(e) => edit(i.id, { quantity: Math.min(1000, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} />
              ×
              <Price label={`${title}, line ${n + 1}, price`} cents={i.cents} onChange={(cents) => edit(i.id, { cents })} />
              <label className="ml-auto flex items-center gap-2 text-foreground">
                <Checkbox checked={i.optional} onCheckedChange={(o) => edit(i.id, { optional: o === true })} /> Optional
              </label>
            </div>
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" variant="secondary" className={rows.length ? "mt-3" : undefined} disabled={all.length >= 40} onClick={add}>
        <Plus /> Add a line
      </Button>
    </section>
  );
}

function Price({ label, cents, onChange }: { label: string; cents: number; onChange: (c: number) => void }) {
  const [text, setText] = useState(cents ? centsToInput(cents) : "");
  const bad = text.trim() !== "" && parseMoneyToCents(text) === null;
  return (
    <Input
      aria-label={label}
      aria-invalid={bad || undefined}
      inputMode="decimal"
      className="w-28 text-right tabular-nums"
      placeholder="0.00"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const c = parseMoneyToCents(e.target.value);
        onChange(c === null || c < 0 ? 0 : Math.min(c, 100_000_000));
      }}
      onBlur={() => setText(cents ? centsToInput(cents) : "")}
    />
  );
}

function SendDialog({ id, prospect: who, url, title, status, templates, extras, onClose }: Props & { prospect: Prospect; url: string; title: string; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState(() => ({
    channel: (who.email ? "email" : "sms") as "email" | "sms",
    subject: title,
    body: `Hi {{first_name}},\n\nHere's what we talked about, with prices. You can read it and sign it on this page:\n${url}\n\nReply with any questions.\n\n{{my_name}}\n{{my_company}}`,
  }));
  const why = v.channel === "email" ? (!who.email ? "There's no email address for them yet." : who.dndEmail ? "They asked not to be emailed." : null) : !who.phone ? "There's no phone number for them yet." : who.dndSms ? "They asked not to be texted." : null;
  const block = why ?? (!who.consentBasis ? "Record why you can message them first, on their page under Email and text consent." : null);
  const done = (r: { data?: unknown }) => {
    const d = r.data as { ok: boolean; error: string | null };
    if (!d.ok) toast.error(`The proposal is open, but the message didn't go out. ${d.error ?? ""} Copy the link and send it yourself.`);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title={status === "sent" ? "Send it again" : `Send to ${who.contactName ?? who.company}`} description={status === "sent" ? undefined : "Their deal moves to the proposal stage with this price on it."}>
        <DialogBody className="space-y-4">
          <ChannelTabs value={v.channel} onChange={(channel) => setV({ ...v, channel, body: channel === "sms" ? `Hi {{first_name}}, here's the proposal from {{my_company}}: ${url}` : v.body })} allow={["email", "sms"]} />
          {block ? <Alert tone="info">{block} You can still copy the link and share it yourself.</Alert> : <MessageFields id="pp-msg" ready={false} v={v} set={setV} templates={templates} extras={extras} rows={v.channel === "email" ? 10 : 4} />}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" loading={pending} onClick={() => run(() => sendProposalAction(id!, null), (r) => { void copyText(url, "Link"); done(r); })}>
            <Copy /> Copy link instead
          </Button>
          {!block && (
            <Button loading={pending} onClick={() => run(() => sendProposalAction(id!, v), done)}>
              <Send /> Send proposal
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TemplateDialog({ title, body, company, first, onClose }: { title: string; body: ProposalBody; company: string; first: string | null; onClose: () => void }) {
  const { pending, run } = useRun();
  const [name, setName] = useState("");
  // Their names turn back into blanks that fill themselves in for the next prospect.
  const general = (s: string) => {
    let out = s.replaceAll(company, "{{company}}");
    if (first && first.length > 2) out = out.replace(new RegExp(`\\b${first.replace(/[^\p{L}\p{N}]/gu, "")}\\b`, "gu"), "{{first_name}}");
    return out;
  };
  const save = () =>
    run(
      () => saveProposalTemplateAction({ name, title: general(title).slice(0, 160), body: { ...body, terms: general(body.terms), sections: body.sections.map((s) => ({ ...s, heading: general(s.heading), text: general(s.text) })), items: body.items.map((i) => ({ ...i, name: general(i.name), details: general(i.details) })) } }),
      onClose,
    );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title="Save as a template" description={`Where it says ${company}, the next prospect's name goes in.`}>
        <DialogBody>
          <Field label="Name" htmlFor="pp-tpl" hint="Using a name you already have replaces that template.">
            <Input id="pp-tpl" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!name.trim()} onClick={save}>
            Save template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function billLine(i: NonNullable<Props["invoice"]>, money: (c: number) => string) {
  if (i.status === "draft") return "Still a draft. They haven't seen it.";
  if (i.status === "void") return "It was canceled.";
  if (!i.left) return `Paid in full, ${money(i.paid)}.`;
  if (i.now) return `${i.paid ? `${money(i.paid)} is paid. ` : ""}They haven't paid the ${money(i.now)} due at signing yet. Their proposal link still asks for it.`;
  return `${i.paid ? `${money(i.paid)} is paid, and ` : ""}${money(i.left)} is still owed.`;
}

function SignedCard({ id, start, signed, invoice, canInvoice, currency, prospect, pending, run }: Props & { signed: NonNullable<Props["signed"]>; pending: boolean; run: ReturnType<typeof useRun>["run"] }) {
  const router = useRouter();
  const t = proposalTotals(start.body, signed.chosen);
  const [first, setFirst] = useState(!t.once.total);
  const due = t.once.total + (first ? t.monthly.total : 0);
  return (
    <Card>
      <CardHeader title={`${signed.name} signed it`} description={invoice && !invoice.left && invoice.paid ? "The deal is won and paid. Next, get them started." : "The deal is won. Next, get paid and get them started."} />
      <CardBody className="space-y-5">
        <div>
          <h3 className="mb-1 text-[13.5px] font-medium">Invoice</h3>
          {invoice ? (
            <div className="space-y-3">
              <p className="text-[13.5px] text-muted-foreground">{billLine(invoice, (c) => formatMoney(c, currency))}</p>
              <Link href={`/invoices/${invoice.id}`} className={buttonVariants({ variant: "secondary" })}>
                Open invoice {invoice.number}
              </Link>
            </div>
          ) : canInvoice ? (
            <div className="space-y-3">
              {t.monthly.total > 0 && t.once.total > 0 && (
                <label className="flex items-center gap-2 text-[13.5px]">
                  <Checkbox checked={first} onCheckedChange={(o) => setFirst(o === true)} /> Add the first month
                </label>
              )}
              <p className="text-[13.5px] text-muted-foreground">A draft for {formatMoney(due, currency)}. They become a customer, and nothing is sent until you send it.</p>
              <Button loading={pending} onClick={() => run(() => invoiceProposalAction(id!, first), (r) => router.push(`/invoices/${(r.data as { id: string }).id}`))}>
                Make draft invoice
              </Button>
            </div>
          ) : (
            <p className="text-[13.5px] text-muted-foreground">Someone who can make invoices has to do this part.</p>
          )}
        </div>
        {prospect && (
          <div>
            <h3 className="mb-1 text-[13.5px] font-medium">Their record</h3>
            <p className="mb-3 text-[13.5px] text-muted-foreground">Open a Squall account for them there, if that&apos;s what they bought.</p>
            <Link href={`/outbound/prospects/${prospect.id}`} className={buttonVariants({ variant: "secondary" })}>
              Open {prospect.company}
            </Link>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function DeleteTemplate({ id, name }: { id: string; name: string }) {
  const { pending, run } = useRun();
  const [ask, setAsk] = useState(false);
  return (
    <>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${name}`} onClick={() => setAsk(true)}>
        <X />
      </Button>
      <Dialog open={ask} onOpenChange={setAsk}>
        <DialogContent size="sm" title={`Delete ${name}?`} description="Proposals made from it stay as they are.">
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsk(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deleteProposalTemplateAction(id), () => setAsk(false))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

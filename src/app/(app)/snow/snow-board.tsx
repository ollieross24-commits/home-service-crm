"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Camera, Check, CheckCircle2, Receipt, Snowflake, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/misc";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { centsToInput, formatMoney } from "@/lib/money";
import { toE164 } from "@/lib/phone";
import { CONTRACTS, type SnowContract } from "@/lib/snow";
import { addSnowClientAction, billSeasonAction, billVisitsAction, removeSnowClientAction, startRunAction, updateSnowClientAction } from "./actions";

type Client = { id: string; customerId: string; name: string; contract: SnowContract; priceCents: number; what: string; minutes: number; active: boolean; address: string; billedSeason: string | null };
type Stop = { id: string; number: number; status: string; at: string; customer: string; phone: string | null; address: string; totalCents: number; token: string; before: number; after: number; invoiced: boolean };
type Props = {
  date: string;
  today: string;
  season: string;
  appUrl: string;
  clients: Client[];
  stops: Stop[];
  members: { userId: string; name: string }[];
  bill: { count: number; totalCents: number };
  canManage: boolean;
  canRun: boolean;
  canBill: boolean;
};

const STATUS: Record<string, { label: string; tone: "neutral" | "info" | "warning" | "success" }> = {
  scheduled: { label: "To do", tone: "neutral" },
  rescheduled: { label: "To do", tone: "neutral" },
  en_route: { label: "On the way", tone: "info" },
  started: { label: "Clearing", tone: "warning" },
  completed: { label: "Cleared", tone: "success" },
};

export function SnowBoard(p: Props) {
  const done = p.stops.filter((s) => s.status === "completed").length;
  const activeClients = p.clients.filter((c) => c.active);
  return (
    <div className="space-y-5">
      <RunCard {...p} activeCount={activeClients.length} />
      <Card>
        <CardHeader
          title={p.stops.length ? `${done} of ${p.stops.length} cleared` : "Run for this day"}
          description={p.stops.length ? "In route order. Open a walk to add its before and after photos, then text the customer the photos when you are ready." : undefined}
          actions={<Snowflake className="size-5 text-muted-foreground" aria-hidden />}
        />
        {p.stops.length > 0 && (
          <div className="px-4 pb-3" aria-hidden>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(done / p.stops.length) * 100}%` }} />
            </div>
          </div>
        )}
        {p.stops.length === 0 ? (
          <EmptyState icon={<Snowflake />} title="No run planned for this day" description={p.clients.length ? "Plan a run above and every active client gets a job in route order." : "Add your walkway clients below, then plan a run."} />
        ) : (
          <ul className="divide-y divide-border">
            {p.stops.map((s) => (
              <StopRow key={s.id} s={s} appUrl={p.appUrl} />
            ))}
          </ul>
        )}
      </Card>
      {p.canBill && <BillCard bill={p.bill} />}
      <ClientsCard {...p} />
    </div>
  );
}

function RunCard({ date, today, members, canRun, activeCount, stops }: Props & { activeCount: number }) {
  const [time, setTime] = useState("07:00");
  const [crew, setCrew] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  if (!canRun) return null;
  const go = () =>
    start(async () => {
      const r = await startRunAction(date, time, crew, note);
      (r.ok ? toast.success : toast.error)(r.message ?? (r.ok ? "Done" : "Couldn't plan the run"));
    });
  return (
    <Card>
      <CardHeader title={date === today ? "Plan today's storm run" : `Plan the run for ${date}`} description="One job per active client, in the shortest route, in back-to-back slots. Nothing is sent to your customers." />
      <CardBody className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <Field label="First stop at" htmlFor="snow-start">
            <Input id="snow-start" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Note for the crew" htmlFor="snow-note" hint="Shown on every job, like “wet snow, bring the heavy shovels”.">
            <Input id="snow-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
        </div>
        {members.length > 0 && (
          <fieldset>
            <legend className="mb-1.5 text-[13.5px] font-medium">Who is clearing</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {members.map((m) => (
                <label key={m.userId} className="flex items-center gap-2 text-[14px]">
                  <Checkbox checked={crew.includes(m.userId)} onCheckedChange={(v) => setCrew((c) => (v ? [...c, m.userId] : c.filter((x) => x !== m.userId)))} /> {m.name}
                </label>
              ))}
            </div>
            <p className="mt-1 text-[12.5px] text-muted-foreground">Leave everyone unticked to assign the walks later.</p>
          </fieldset>
        )}
        <Button onClick={go} loading={pending} disabled={activeCount === 0}>
          Plan run for {activeCount} {activeCount === 1 ? "walk" : "walks"}
        </Button>
        {stops.length > 0 && <p className="text-[12.5px] text-muted-foreground">Walks already planned for this day are skipped, so running it again is safe.</p>}
      </CardBody>
    </Card>
  );
}

function StopRow({ s, appUrl }: { s: Stop; appUrl: string }) {
  const st = STATUS[s.status] ?? { label: s.status, tone: "neutral" as const };
  const e164 = toE164(s.phone);
  const link = `${appUrl}/p/job/${s.token}`;
  const body = encodeURIComponent(`Your walkway has been cleared. Here are the before and after photos: ${link}`);
  const hasPhotos = s.before > 0 && s.after > 0;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className="w-16 shrink-0 text-[13px] tabular text-muted-foreground">{s.at}</span>
      <span className="min-w-0 basis-[calc(100%-5rem)] sm:flex-1 sm:basis-0">
        <Link href={`/jobs/${s.id}`} className="block truncate text-[14.5px] font-medium hover:underline">
          {s.customer}
        </Link>
        <span className="block truncate text-[12.5px] text-muted-foreground">{s.address || "No address"}</span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5 pl-[4.75rem] sm:shrink-0 sm:pl-0">
        <Badge tone={st.tone}>{st.label}</Badge>
        <Badge tone={hasPhotos ? "success" : "neutral"} title="Before and after photos">
          <Camera className="size-3" aria-hidden /> {s.before}/{s.after}
        </Badge>
        {s.invoiced && (
          <Badge tone="primary">
            <Receipt className="size-3" aria-hidden /> Invoiced
          </Badge>
        )}
        {s.totalCents === 0 && <Badge>Seasonal</Badge>}
      </span>
      {s.status === "completed" && e164 && hasPhotos && (
        <a href={`sms:${e164}?&body=${body}`} className="ml-[4.75rem] shrink-0 sm:ml-0 rounded-md border border-border-strong bg-surface px-2.5 py-1 text-[12.5px] font-medium hover:bg-surface-2">
          Text photos
        </a>
      )}
    </li>
  );
}

function BillCard({ bill }: { bill: { count: number; totalCents: number } }) {
  const [email, setEmail] = useState(false);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      const r = await billVisitsAction(email);
      (r.ok ? toast.success : toast.error)(r.message ?? "Done");
    });
  return (
    <Card>
      <CardHeader title="Invoice cleared walks" description="Every cleared walk that is not invoiced yet, from any storm. Seasonal visits are $0 and are billed with the season fee below." actions={<Receipt className="size-5 text-muted-foreground" aria-hidden />} />
      <CardBody className="space-y-3">
        <p className="text-[14px]">
          {bill.count === 0 ? (
            <span className="text-muted-foreground">Nothing to invoice right now.</span>
          ) : (
            <>
              <strong className="font-semibold tabular">{bill.count}</strong> cleared {bill.count === 1 ? "walk" : "walks"} worth <strong className="font-semibold tabular">{formatMoney(bill.totalCents)}</strong> before tax.
            </>
          )}
        </p>
        <label className="flex items-center gap-2 text-[13.5px]">
          <Checkbox checked={email} onCheckedChange={(v) => setEmail(v === true)} /> Also email each invoice to the customer
        </label>
        <Button onClick={go} loading={pending} disabled={bill.count === 0}>
          {email ? "Invoice and email" : "Make the invoices"}
        </Button>
        {!email && bill.count > 0 && <p className="text-[12.5px] text-muted-foreground">Invoices are made and left unsent. Send them from Invoices whenever you like.</p>}
      </CardBody>
    </Card>
  );
}

const blank = { contract: "per_visit" as SnowContract, price: "", what: "", minutes: 20 };

function ClientsCard({ clients, canManage, canBill, season, today }: Props) {
  const [cust, setCust] = useState<CustomerOption | null>(null);
  const [f, setF] = useState(blank);
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(clients.length === 0);
  const add = () =>
    start(async () => {
      if (!cust) {
        toast.error("Choose a customer");
        return;
      }
      const r = await addSnowClientAction(cust.id, f);
      if (r.ok) {
        toast.success(r.message ?? "Added");
        setCust(null);
        setF(blank);
        setOpen(false);
      } else toast.error(r.fieldErrors?.price?.[0] ?? r.fieldErrors?.minutes?.[0] ?? r.message ?? "Couldn't add");
    });
  return (
    <Card>
      <CardHeader title={`Walkway clients (${clients.filter((c) => c.active).length})`} description="The properties a storm run visits. The customer is who gets billed, at their primary address." />
      {canManage && !open && (
        <CardBody className="border-b border-border">
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Add a walkway client
          </Button>
        </CardBody>
      )}
      {canManage && open && (
        <CardBody className="grid gap-3 border-b border-border sm:grid-cols-6">
          <div className="sm:col-span-3">
            <Field label="Customer" htmlFor="snow-cust">
              <CustomerPicker value={cust} onChange={setCust} />
            </Field>
          </div>
          <div className="sm:col-span-3">
            <Field label="Billing" htmlFor="snow-contract">
              <Select id="snow-contract" value={f.contract} onChange={(e) => setF({ ...f, contract: e.target.value as SnowContract })}>
                {CONTRACTS.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}: {c.hint}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label={f.contract === "seasonal" ? "Season fee ($)" : "Price per visit ($)"} htmlFor="snow-price">
              <Input id="snow-price" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="30" />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Minutes per visit" htmlFor="snow-min">
              <Input id="snow-min" inputMode="numeric" value={String(f.minutes)} onChange={(e) => setF({ ...f, minutes: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            </Field>
          </div>
          <div className="sm:col-span-6">
            <Field label="What to clear" htmlFor="snow-what">
              <Textarea id="snow-what" rows={2} value={f.what} onChange={(e) => setF({ ...f, what: e.target.value })} placeholder="Front walk, 3 steps and the side path. Salt the steps." />
            </Field>
          </div>
          <div className="sm:col-span-6">
            <Button onClick={add} loading={pending}>
              Add to the snow list
            </Button>
          </div>
        </CardBody>
      )}
      {clients.length === 0 ? (
        <EmptyState icon={<Snowflake />} title="No walkway clients yet" description="Add the properties you clear. Each storm run makes a job for every one of them." />
      ) : (
        <ul className="divide-y divide-border">
          {clients.map((c) => (
            <ClientRow key={c.id} c={c} canManage={canManage} canBill={canBill} season={season} today={today} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ClientRow({ c, canManage, canBill, season, today }: { c: Client; canManage: boolean; canBill: boolean; season: string; today: string }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ contract: c.contract, price: centsToInput(c.priceCents), what: c.what, minutes: c.minutes });
  const [email, setEmail] = useState(false);
  const [pending, start] = useTransition();
  const save = (active = c.active) =>
    start(async () => {
      const r = await updateSnowClientAction(c.id, { ...f, active });
      if (r.ok) {
        toast.success("Saved");
        setEdit(false);
      } else toast.error(r.fieldErrors?.price?.[0] ?? r.message ?? "Couldn't save");
    });
  const remove = () =>
    start(async () => {
      if (!confirm(`Take ${c.name} off the snow list?`)) return;
      const r = await removeSnowClientAction(c.id);
      if (!r.ok) toast.error(r.message ?? "Couldn't remove");
    });
  const bill = () =>
    start(async () => {
      const r = await billSeasonAction(c.id, today, email);
      (r.ok ? toast.success : toast.error)(r.message ?? "Done");
    });
  const seasonal = c.contract === "seasonal";
  return (
    <li className="space-y-2 px-4 py-3 text-[13.5px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <Link href={`/customers/${c.customerId}`} className={`block truncate text-[14.5px] font-medium hover:underline ${c.active ? "" : "text-muted-foreground line-through"}`}>
            {c.name}
          </Link>
          <span className="block truncate text-[12.5px] text-muted-foreground">{c.address || "No address on file"}{c.what ? ` · ${c.what}` : ""}</span>
        </span>
        <Badge tone={seasonal ? "info" : "neutral"}>{seasonal ? `Season ${formatMoney(c.priceCents)}` : `${formatMoney(c.priceCents)} per visit`}</Badge>
        <span className="text-[12.5px] text-muted-foreground">{c.minutes} min</span>
        {c.billedSeason === season && seasonal && (
          <Badge tone="success">
            <Check className="size-3" aria-hidden /> Billed {season}
          </Badge>
        )}
        {canManage && (
          <span className="flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEdit((v) => !v)}>
              {edit ? "Close" : "Edit"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => save(!c.active)} loading={pending}>
              {c.active ? "Pause" : "Resume"}
            </Button>
            <Button size="icon-sm" variant="danger-ghost" onClick={remove} aria-label={`Remove ${c.name}`}>
              <Trash2 />
            </Button>
          </span>
        )}
      </div>
      {edit && (
        <div className="grid gap-3 rounded-lg border border-border bg-surface-2/50 p-3 sm:grid-cols-6">
          <div className="sm:col-span-2">
            <Field label="Billing" htmlFor={`ct-${c.id}`}>
              <Select id={`ct-${c.id}`} value={f.contract} onChange={(e) => setF({ ...f, contract: e.target.value as SnowContract })}>
                {CONTRACTS.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Price ($)" htmlFor={`pr-${c.id}`}>
              <Input id={`pr-${c.id}`} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Minutes" htmlFor={`mn-${c.id}`}>
              <Input id={`mn-${c.id}`} inputMode="numeric" value={String(f.minutes)} onChange={(e) => setF({ ...f, minutes: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            </Field>
          </div>
          <div className="sm:col-span-6">
            <Field label="What to clear" htmlFor={`wh-${c.id}`}>
              <Textarea id={`wh-${c.id}`} rows={2} value={f.what} onChange={(e) => setF({ ...f, what: e.target.value })} />
            </Field>
          </div>
          <div className="sm:col-span-6">
            <Button size="sm" onClick={() => save()} loading={pending}>
              Save
            </Button>
          </div>
        </div>
      )}
      {seasonal && canBill && c.active && c.billedSeason !== season && c.priceCents > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" onClick={bill} loading={pending}>
            <CheckCircle2 /> Bill the {season} season fee
          </Button>
          <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <Checkbox checked={email} onCheckedChange={(v) => setEmail(v === true)} /> Email it too
          </label>
        </div>
      )}
    </li>
  );
}

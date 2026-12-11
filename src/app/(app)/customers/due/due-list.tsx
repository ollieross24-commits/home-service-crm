"use client";
import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, ChevronDown, Mail, MessageSquare, MoreHorizontal, Phone } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Select } from "@/components/ui/input";
import { WxChip } from "@/components/crm/weather";
import { REBOOK_CHOICES, type DueBucket } from "@/lib/rebook";
import type { WxView } from "@/lib/weather";
import type { ActionState } from "@/lib/action-state";
import { hideFromDueAction, setRebookDefaultAction, showInDueAction } from "./actions";

export type DueRowData = {
  id: string;
  name: string;
  address: string | null;
  lastJobId: string;
  last: string;
  every: string;
  due: string;
  bucket: DueBucket;
  avg: string | null;
  phone: string | null;
  email: string | null;
  smsOk: boolean;
  emailOk: boolean;
  message: string;
};

const TONE = { due: "warning", overdue: "danger", soon: "primary" } as const;
const SUBJECT = "Time for your next visit?";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.message ?? "That didn't work. Try again.");
      router.refresh();
    });
  return { pending, run };
}

export function DueRow({ c, canEdit, canBook }: { c: DueRowData; canEdit: boolean; canBook: boolean }) {
  const { pending, run } = useAction();
  const sms = c.phone ? `sms:${c.phone}?&body=${encodeURIComponent(c.message)}` : null;
  const gmail = c.email ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(c.email)}&su=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(c.message)}` : null;
  const mailto = c.email ? `mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(c.message)}` : null;
  return (
    <li className="px-4 py-3 sm:px-5" aria-busy={pending || undefined}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={`/customers/${c.id}`} className="font-medium hover:text-primary hover:underline">
              {c.name}
            </Link>
            <Badge tone={TONE[c.bucket]}>{c.due}</Badge>
          </div>
          <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{c.last}</p>
          <p className="truncate text-[12.5px] text-subtle-foreground">
            {c.every}
            {c.address ? ` · ${c.address}` : ""}
          </p>
        </div>
        {c.avg && (
          <div className="shrink-0 text-right">
            <p className="text-[14px] font-semibold tabular">{c.avg}</p>
            <p className="text-[11.5px] text-subtle-foreground">usual job</p>
          </div>
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {canBook && (
          <Link href={`/jobs/new?customer=${c.id}&again=${c.lastJobId}`} className={buttonVariants({ size: "sm" })}>
            <CalendarPlus /> Book again
          </Link>
        )}
        {c.phone && (
          <a href={`tel:${c.phone}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Phone /> Call
          </a>
        )}
        {sms && c.smsOk && (
          <a href={sms} className={buttonVariants({ variant: "secondary", size: "sm" })} title="Opens your phone's messages with a note you can change">
            <MessageSquare /> Text
          </a>
        )}
        {gmail && mailto && c.emailOk && (
          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="secondary" size="sm">
                <Mail /> Email <ChevronDown className="size-3.5 opacity-60" />
              </Button>
            </DropdownTrigger>
            <DropdownContent align="start">
              <DropdownItem asChild>
                <a href={gmail} target="_blank" rel="noreferrer">
                  Open in Gmail
                </a>
              </DropdownItem>
              <DropdownItem asChild>
                <a href={mailto}>Open in my mail app</a>
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
        )}
        {(!c.smsOk || !c.emailOk) && (c.phone || c.email) && (
          <span className="text-[12px] text-subtle-foreground">{!c.smsOk && !c.emailOk ? "Opted out of texts and emails" : !c.smsOk ? "Opted out of texts" : "Opted out of emails"}</span>
        )}
        {canEdit && (
          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={`Snooze or hide ${c.name}`} disabled={pending}>
                <MoreHorizontal />
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>Hide from this list</DropdownLabel>
              <DropdownItem onSelect={() => run(() => hideFromDueAction(c.id, 1))}>Snooze 1 month</DropdownItem>
              <DropdownItem onSelect={() => run(() => hideFromDueAction(c.id, 3))}>Snooze 3 months</DropdownItem>
              <DropdownItem onSelect={() => run(() => hideFromDueAction(c.id, 6))}>Snooze 6 months</DropdownItem>
              <DropdownSeparator />
              <DropdownItem onSelect={() => run(() => hideFromDueAction(c.id, "never"))}>Not coming back</DropdownItem>
            </DropdownContent>
          </Dropdown>
        )}
      </div>
    </li>
  );
}

/** A due customer with a free slot on a route that's already booked nearby. */
export type GapRowData = {
  id: string;
  name: string;
  due: string;
  bucket: DueBucket;
  /** "Thu, Dec 17 · 1:30 PM", or just the time on the route planner. */
  when: string;
  /** "with Alex Tech": whose route it joins. */
  who: string | null;
  /** "1.2 km from #1042 Ann Lee". */
  near: string;
  /** "adds about 2.1 km". */
  adds: string;
  view: WxView | null;
  /** The booking form, filled in for that slot. */
  book: string;
  phone: string | null;
  smsOk: boolean;
  message: string;
};

export function GapRow({ c, canBook }: { c: GapRowData; canBook: boolean }) {
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={`/customers/${c.id}`} className="font-medium hover:text-primary hover:underline">
              {c.name}
            </Link>
            <Badge tone={TONE[c.bucket]}>{c.due}</Badge>
          </div>
          <p className="mt-0.5 text-[13px] font-medium tabular">
            {c.when}
            {c.who && <span className="font-normal text-muted-foreground"> · {c.who}</span>}
          </p>
          <p className="text-[12.5px] text-muted-foreground">
            {c.near} · {c.adds}
          </p>
        </div>
        {c.view && <WxChip view={c.view} small className="mt-0.5" />}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {canBook && (
          <Link href={c.book} className={buttonVariants({ size: "sm" })}>
            <CalendarPlus /> Book this time
          </Link>
        )}
        {c.phone && c.smsOk && (
          <a href={`sms:${c.phone}?&body=${encodeURIComponent(c.message)}`} className={buttonVariants({ variant: "secondary", size: "sm" })} title="Opens your phone's messages with a note you can change">
            <MessageSquare /> Text
          </a>
        )}
        {c.phone && (
          <a href={`tel:${c.phone}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Phone /> Call
          </a>
        )}
      </div>
    </li>
  );
}

/** The Due for service page's "On the way" card: the first few suggestions, the rest a tap away. */
export function OnTheWay({ rows, canBook, limit = 4 }: { rows: GapRowData[]; canBook: boolean; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <Card id="on-the-way" role="region" aria-label="On the way" className="scroll-mt-20">
      <CardHeader
        title={`On the way · ${rows.length}`}
        description="Due customers close to a route that's already booked, each with a free slot that day. Nothing is booked or sent until you do it."
      />
      <ul className="divide-y divide-border">
        {shown.map((c) => (
          <GapRow key={c.id} c={c} canBook={canBook} />
        ))}
      </ul>
      {rows.length > limit && (
        <div className="border-t border-border px-2 py-1.5 sm:px-3">
          <Button variant="ghost" size="sm" onClick={() => setAll((a) => !a)} aria-expanded={all}>
            {all ? "Show fewer" : `Show all ${rows.length}`}
          </Button>
        </div>
      )}
    </Card>
  );
}

export function DefaultCadence({ days, saved }: { days: number; saved: number | null }) {
  const id = useId();
  const { pending, run } = useAction();
  const [value, setValue] = useState(String(saved ?? days));
  const choices = REBOOK_CHOICES.some((c) => c.days === Number(value)) ? REBOOK_CHOICES : [...REBOOK_CHOICES, { days: Number(value), label: `Every ${value} days` }];
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-[13px] text-muted-foreground">
        Default repeat
      </label>
      <Select
        id={id}
        value={value}
        disabled={pending}
        className="h-9 w-40" title="How often customers with only one visit are expected back"
        onChange={(e) => {
          setValue(e.target.value);
          run(() => setRebookDefaultAction(Number(e.target.value)));
        }}
      >
        {choices.map((c) => (
          <option key={c.days} value={c.days}>
            {c.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function HiddenList({ rows, canEdit }: { rows: { id: string; name: string; back: string }[]; canEdit: boolean }) {
  const { pending, run } = useAction();
  const [open, setOpen] = useState(false);
  return (
    <Card className="mt-5">
      {/* The header's rule separates it from the list; closed, it would sit on the card's own bottom edge. */}
      <CardHeader
        className={open ? undefined : "border-b-0"}
        title={`Hidden from this list · ${rows.length}`}
        description="Snoozed customers come back on their own. Anyone marked not coming back stays hidden until you show them again."
        actions={
          <Button variant="ghost" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Hide" : "Show"}
          </Button>
        }
      />
      {open && (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <Link href={`/customers/${r.id}`} className="min-w-0 flex-1 truncate text-[13.5px] font-medium hover:text-primary hover:underline">
                {r.name}
              </Link>
              <span className="shrink-0 text-[12.5px] text-muted-foreground">{r.back}</span>
              {canEdit && (
                <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => showInDueAction(r.id))}>
                  Show again
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

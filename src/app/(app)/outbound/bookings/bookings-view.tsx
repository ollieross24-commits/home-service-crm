"use client";
import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Copy, Lock, MapPin, Phone, Plus, Video } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { DAYS, DAY_LABEL, MEET_HOW, OFFICE_HOURS, type MeetHow } from "@/lib/booking-slots";
import { formatInTz, timeRangeInTz } from "@/lib/dates";
import { QrDialog } from "@/components/crm/qr-dialog";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { WhichOnes } from "@/components/which-ones";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { blockAction, cancelBookingAction, cancelGroupAction, finishGroupAction, finishMeetingAction, removeWaitingAction, unblockAction, bookMeetingAction } from "./actions";
import { BusyCard, type MyCalendar } from "./busy-card";
import { MoveDialog, type Moving } from "./move-dialog";
import { TypeDialog, type Charging, type TypeRow } from "./type-dialog";

type Row = { id: string; typeId: string | null; /** Booked together as one that repeats. */ series: string | null; repeats: string | null; title: string; startsAt: string; endsAt: string; how: string; place: string | null; status: string; answers: { label: string; answer: string }[]; cancelReason: string | null; /** Shared by everybody in the same group meeting. */ group: string | null; seats: number | null; host: string | null; /** More than one of us is in it. */ several: boolean; prospectId: string | null; who: string | null; company: string | null; phone: string | null; /** Online, when they booked it. */ paid: { orderId: string; total: string } | null };
type Waiting = { id: string; typeId: string; startsAt: string; /** They got the email that a place opened. */ told: boolean; prospectId: string; who: string; company: string };
const HOW_ICON: Record<string, typeof Phone> = { phone: Phone, video: Video, in_person: MapPin };
const STATE: Record<string, { label: string; tone: "success" | "danger" | "neutral" }> = { done: { label: "Showed up", tone: "success" }, no_show: { label: "No-show", tone: "danger" }, canceled: { label: "Canceled", tone: "neutral" } };

/** "17:30" as "5:30 PM", like the rest of Squall. */
const clock = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h % 24 < 12 ? "AM" : "PM"}`;
};

const span = (t: TypeRow) => {
  const open = DAYS.filter((d) => t.hours[d]?.length);
  const same = open.every((d) => JSON.stringify(t.hours[d]) === JSON.stringify(t.hours[open[0]]));
  const run = open.length > 2 && DAYS.indexOf(open.at(-1)!) - DAYS.indexOf(open[0]) === open.length - 1;
  const days = run ? `${DAY_LABEL[open[0]].slice(0, 3)} to ${DAY_LABEL[open.at(-1)!].slice(0, 3)}` : open.map((d) => DAY_LABEL[d].slice(0, 3)).join(", ");
  return same && t.hours[open[0]]?.length === 1 ? `${days}, ${clock(t.hours[open[0]]![0][0])} to ${clock(t.hours[open[0]]![0][1])}` : days;
};

export function BookingsView({ types, upcoming, waiting, past, owners, calendars, base, shown, money, me, tz, canEdit }: { money: Charging; types: TypeRow[]; upcoming: Row[]; waiting: Waiting[]; past: Row[]; owners: { id: string; name: string; connected: boolean }[]; calendars: MyCalendar[]; base: string; /** The address in links people open: your own, or Squall's. */ shown: string; me: string; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [type, setType] = useState<TypeRow | null>(null);
  const [qr, setQr] = useState<TypeRow | null>(null);
  const [block, setBlock] = useState<{ title: string; startsAt: string; endsAt: string } | null>(null);
  const [cancel, setCancel] = useState<{ row: Row; why: string; /** Everybody in the group. */ all?: number; /** Don't offer the time again. */ close?: boolean; /** The ones after it too. */ rest?: boolean } | null>(null);
  const [move, setMove] = useState<Moving | null>(null);
  const after = (b: Row) => (b.series ? upcoming.filter((x) => x.series === b.series && x.prospectId === b.prospectId && x.startsAt > b.startsAt).length : 0);
  const fresh = (): TypeRow => ({ id: undefined, slug: "", name: "", description: "", minutes: 30, stepMinutes: 30, how: "phone", place: "", hostIds: [me], together: false, hours: OFFICE_HOURS, bufferMinutes: 0, noticeHours: 4, horizonDays: 30, dailyMax: null, seats: 1, waitlist: true, questions: [], reminders: [{ minutes: 1440, channel: "email" }, { minutes: 60, channel: "sms" }], price: "", taxable: true, terms: "", active: true });
  const ask = past.filter((b) => b.status === "booked");
  const old = past.filter((b) => b.status !== "booked");
  /** Waiting for a time nobody is booked for any more. */
  const alone = waiting.filter((w, i) => !upcoming.some((b) => b.typeId === w.typeId && b.startsAt === w.startsAt) && waiting.findIndex((x) => x.typeId === w.typeId && x.startsAt === w.startsAt) === i);
  const days = [...new Set([...upcoming, ...alone].map((b) => b.startsAt).sort().map((at) => formatInTz(at, tz, "yyyy-MM-dd")))];
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error("Couldn't copy. Select the address instead."));

  const paidIn = (c: { row: Row; all?: number }) => (c.all ? upcoming.filter((b) => b.group === c.row.group) : [c.row]).filter((b) => b.paid);

  /** In a group's own list the time, title and place are said once above it. */
  const line = (b: Row, extra?: React.ReactNode, inGroup = false) => {
    const Icon = b.status === "blocked" ? Lock : HOW_ICON[b.how] ?? Phone;
    const sameDay = formatInTz(b.startsAt, tz, "yyyy-MM-dd") === formatInTz(b.endsAt, tz, "yyyy-MM-dd");
    const when = b.status === "blocked" && !sameDay ? `To ${formatInTz(b.endsAt, tz, "EEE MMM d")}` : b.status === "blocked" || (b.status === "booked" && !ask.includes(b)) ? timeRangeInTz(b.startsAt, b.endsAt, tz) : formatInTz(b.startsAt, tz, "EEE MMM d, h:mm a");
    return (
      <li key={b.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px]", inGroup ? "py-2" : "px-5 py-3")}>
        {!inGroup && (
          <>
            <span className="w-36 shrink-0 whitespace-nowrap tabular-nums">{when}</span>
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={b.status === "blocked" ? "Blocked" : MEET_HOW[b.how as MeetHow]} />
          </>
        )}
        <span className="min-w-0 flex-1 basis-40">
          {b.prospectId ? (
            <Link href={`/outbound/prospects/${b.prospectId}`} className="font-medium hover:underline">
              {b.who}
            </Link>
          ) : (
            <span className="font-medium">{b.title}</span>
          )}
          <span className="block truncate text-[12.5px] text-muted-foreground">{[b.paid ? `Paid ${b.paid.total}` : null, b.prospectId && !inGroup ? b.title : null, b.company !== b.who ? b.company : null, !inGroup && !b.several ? b.host : null, b.cancelReason].filter(Boolean).join(", ")}</span>
          {b.several && <span className="block text-[12.5px] text-muted-foreground">{b.host}</span>}
          {b.repeats && b.status === "booked" && !ask.includes(b) && <span className="block text-[12.5px] text-muted-foreground">{b.repeats}</span>}
        </span>
        {extra}
      </li>
    );
  };

  const waitingFor = (t: { typeId: string | null; startsAt: string }) => waiting.filter((w) => w.typeId === t.typeId && w.startsAt === t.startsAt);
  const queue = (rows: Waiting[], room: boolean) =>
    rows.length > 0 && (
      <details className="group" open={rows.length <= 5}>
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 text-[12.5px] text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
          {rows.length} waiting for a place
        </summary>
        <ul className="divide-y divide-border">
          {rows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 text-[13.5px]">
              <span className="min-w-0 flex-1 basis-40">
                <Link href={`/outbound/prospects/${w.prospectId}`} className="font-medium hover:underline">
                  {w.who}
                </Link>
                <span className="block truncate text-[12.5px] text-muted-foreground">{[w.company !== w.who ? w.company : null, w.told ? "Told that a place is open" : null].filter(Boolean).join(", ")}</span>
              </span>
              {canEdit && (
                <span className="flex gap-1.5">
                  {room && (
                    <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => bookMeetingAction(w.prospectId, w.typeId, w.startsAt))}>
                      Give a place
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" disabled={pending} aria-label={`Take ${w.who} off the waitlist`} onClick={() => run(() => removeWaitingAction(w.id, w.prospectId))}>
                    Remove
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </details>
    );
  const group = (all: Row[], when: string, actions: React.ReactNode, each: (b: Row) => React.ReactNode, below?: React.ReactNode) => {
    const [b] = all;
    const Icon = HOW_ICON[b.how] ?? Video;
    return (
      <li key={b.group} className="px-5 py-3 text-[13.5px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="w-36 shrink-0 whitespace-nowrap tabular-nums">{when}</span>
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={MEET_HOW[b.how as MeetHow]} />
          <span className="min-w-0 flex-1 basis-40">
            <span className="font-medium">{b.title}</span>
            {b.host && <span className="block text-[12.5px] text-muted-foreground">{b.host}</span>}
          </span>
          {actions}
        </div>
        <div className="mt-1 sm:ml-44">
        <details className="group" open={all.length <= 5}>
          <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 text-[12.5px] text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
            {ask.includes(b) ? `${all.length} to mark` : b.seats && b.seats > 1 ? `${all.length} of ${b.seats} places taken` : `${all.length} coming`}
          </summary>
          <ul className="divide-y divide-border">{all.map((x) => line(x, each(x), true))}</ul>
        </details>
        {below}
        </div>
      </li>
    );
  };
  /** Rows in order, with everybody in one group under the first of them. */
  const grouped = (rows: Row[]) => rows.filter((b, i) => !b.group || rows.findIndex((x) => x.group === b.group) === i).map((b) => (b.group ? rows.filter((x) => x.group === b.group) : [b]));
  const showed = (b: Row) =>
    canEdit && (
      <span className="flex gap-1.5">
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => finishMeetingAction(b.id, "done", b.prospectId))}>
          Yes
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => finishMeetingAction(b.id, "no_show", b.prospectId))}>
          No
        </Button>
      </span>
    );
  const join = (b: Row) =>
    b.how === "video" &&
    b.place && (
      <a href={b.place} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "secondary" })}>
        Join
      </a>
    );
  const cancelOne = (b: Row) =>
    canEdit && (
      <Button size="sm" variant="ghost" onClick={() => setCancel({ row: b, why: "" })}>
        Cancel
      </Button>
    );

  const moveOne = (b: Row) => {
    const { typeId } = b;
    return (
      canEdit &&
      typeId && (
        <Button size="sm" variant="ghost" onClick={() => setMove({ ...b, typeId, after: after(b) })}>
          Move
        </Button>
      )
    );
  };

  return (
    <>
      <PageHeader
        title="Meetings"
        description="Share a page, prospects pick a time you're free, and reminders go out by themselves."
        actions={
          canEdit ? (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => { const s = new Date(Math.ceil(Date.now() / 3600_000) * 3600_000); setBlock({ title: "", startsAt: s.toISOString(), endsAt: new Date(s.getTime() + 3600_000).toISOString() }); }}>
                Block time
              </Button>
              <Button onClick={() => setType(fresh())}>
                <Plus /> New booking page
              </Button>
            </div>
          ) : undefined
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          {ask.length > 0 && (
            <Card>
              <CardHeader title="Did they show up?" />
              <ul className="divide-y divide-border">
                {grouped(ask).map((all) =>
                  all[0].group
                    ? group(
                        all,
                        formatInTz(all[0].startsAt, tz, "EEE MMM d, h:mm a"),
                        canEdit && (
                          <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => finishGroupAction(all[0].id))}>
                            {all.length === 1 ? "Showed up" : `All ${all.length} showed up`}
                          </Button>
                        ),
                        showed,
                      )
                    : line(all[0], showed(all[0])),
                )}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="Coming up" />
            {days.length === 0 ? (
              <EmptyState title="Nothing booked" description={types.length ? "Send a booking page link to a prospect, or book one from their record." : "Make a booking page, then put its link in your emails and on your site."} />
            ) : (
              days.map((d) => (
                <section key={d} aria-label={formatInTz(`${d}T12:00:00Z`, "UTC", "EEEE, MMMM d")}>
                  <h3 className="border-b border-t border-border bg-surface-2/50 px-5 py-1.5 text-[12.5px] font-medium text-muted-foreground first:border-t-0">{formatInTz(`${d}T12:00:00Z`, "UTC", "EEEE, MMMM d")}</h3>
                  <ul className="divide-y divide-border">
                    {grouped(upcoming.filter((b) => formatInTz(b.startsAt, tz, "yyyy-MM-dd") === d)).map((all) => {
                      const [b] = all;
                      const same = upcoming.filter((x) => x.typeId === b.typeId && x.startsAt === b.startsAt);
                      // Two of us can each have a group at that time. The list is under the first.
                      const queued = same[0] === b ? queue(waitingFor(b), !!b.seats && same.length < b.seats * new Set(same.map((x) => x.group)).size) : null;
                      if (b.group)
                        return group(
                          all,
                          timeRangeInTz(b.startsAt, b.endsAt, tz),
                          <span className="flex gap-1.5">
                            {join(b)}
                            {canEdit && (
                              <Button size="sm" variant="ghost" onClick={() => setCancel({ row: b, why: "", all: all.length, close: true })}>
                                Cancel for everyone
                              </Button>
                            )}
                          </span>,
                          cancelOne,
                          queued,
                        );
                      return line(
                        b,
                        b.status === "blocked" ? (
                          canEdit && (
                            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => unblockAction(b.id))}>
                              Open it again
                            </Button>
                          )
                        ) : (
                          <span className="flex gap-1.5">
                            {b.how === "phone" && b.phone && (
                              <a href={`tel:+1${b.phone}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                                {formatPhone(b.phone)}
                              </a>
                            )}
                            {join(b)}
                            {moveOne(b)}
                            {cancelOne(b)}
                          </span>
                        ),
                      );
                    })}
                    {alone.filter((w) => formatInTz(w.startsAt, tz, "yyyy-MM-dd") === d).map((w) => (
                      <li key={w.id} className="px-5 py-3 text-[13.5px]">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                          <span className="w-36 shrink-0 whitespace-nowrap tabular-nums">{formatInTz(w.startsAt, tz, "h:mm a")}</span>
                          <span className="min-w-0 flex-1 basis-40">
                            <span className="font-medium">{types.find((t) => t.id === w.typeId)?.name}</span>
                            <span className="block text-[12.5px] text-muted-foreground">Nobody booked</span>
                          </span>
                        </div>
                        <div className="mt-1 sm:ml-44">{queue(waitingFor(w), true)}</div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </Card>
          {old.length > 0 && (
            <Card>
              <CardHeader title="Last 60 days" />
              <ul className="divide-y divide-border">{old.map((b) => line(b, <Badge tone={STATE[b.status]?.tone}>{STATE[b.status]?.label ?? b.status}</Badge>))}</ul>
            </Card>
          )}
        </div>

        <div className="space-y-4 self-start">
        <Card>
          <CardHeader title="Booking pages" />
          {types.length === 0 ? (
            <CardBody className="text-[13.5px] text-muted-foreground">None yet. Start with a 15-minute intro call.</CardBody>
          ) : (
            <ul className="divide-y divide-border">
              {types.map((t) => (
                <li key={t.id} className="space-y-2 px-5 py-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium">{t.name}</p>
                      <p className="text-[12.5px] text-muted-foreground">
                        {t.minutes} minutes, {MEET_HOW[t.how].toLowerCase()}{t.seats > 1 ? `, up to ${t.seats} people` : t.together ? `, ${t.hostIds.length} hosts together` : ""}. {span(t)}.{t.price && ` ${formatMoney(parseMoneyToCents(t.price), money.currency)}${t.taxable && money.chargesTax ? " plus tax" : ""}.`}
                      </p>
                    </div>
                    {!t.active && <Badge>Off</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" disabled={!t.active} onClick={() => copy(`${shown}/b/${t.slug}`, "Link")}>
                      <Copy /> Copy link
                    </Button>
                    <a href={`/b/${t.slug}`} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "ghost" })}>
                      See it
                    </a>
                    {canEdit && (
                      <Button size="sm" variant="ghost" onClick={() => setType(t)}>
                        Edit
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={!t.active} onClick={() => copy(`<iframe src="${base}/b/${t.slug}" title="Book a time" style="width:100%;height:720px;border:0"></iframe>`, "Code for your site")}>
                      Copy code for a site
                    </Button>
                    <Button size="sm" variant="ghost" disabled={!t.active} onClick={() => setQr(t)}>
                      QR code
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <BusyCard calendars={calendars} />
        </div>
      </div>

      {qr && <QrDialog url={`${shown}/b/${qr.slug}`} name={qr.name} hint="Scanning it opens this booking page." onClose={() => setQr(null)} />}
      {type && <TypeDialog key={type.id ?? "new"} value={type} owners={owners} money={money} onClose={() => setType(null)} />}

      <Dialog open={!!block} onOpenChange={(o) => !o && setBlock(null)}>
        {block && (
          <DialogContent size="sm" title="Block time" description="Nobody can book you then.">
            <DialogBody>
              <Field label="From" htmlFor="bt-from">
                <Input id="bt-from" type="datetime-local" value={isoToLocalInput(block.startsAt, tz)} onChange={(e) => setBlock({ ...block, startsAt: localInputToIso(e.target.value, tz) ?? block.startsAt })} />
              </Field>
              <Field label="To" htmlFor="bt-to">
                <Input id="bt-to" type="datetime-local" value={isoToLocalInput(block.endsAt, tz)} onChange={(e) => setBlock({ ...block, endsAt: localInputToIso(e.target.value, tz) ?? block.endsAt })} />
              </Field>
              <Field label="What for" htmlFor="bt-title" hint="Only your team sees this.">
                <Input id="bt-title" value={block.title} onChange={(e) => setBlock({ ...block, title: e.target.value })} maxLength={100} />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setBlock(null)}>
                Close
              </Button>
              <Button loading={pending} onClick={() => run(() => blockAction(block), () => setBlock(null))}>
                Block time
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {move && <MoveDialog m={move} tz={tz} onClose={() => setMove(null)} />}

      <Dialog open={!!cancel} onOpenChange={(o) => !o && setCancel(null)}>
        {cancel && (
          <DialogContent size="sm" title={cancel.all ? `Cancel "${cancel.row.title}" for everyone?` : `Cancel ${cancel.row.title}?`} description={cancel.all ? `${cancel.all === 1 ? "1 person gets" : `${cancel.all} people get`} an email saying it's canceled.` : `${cancel.row.who} gets an email saying it's canceled.`}>
            <DialogBody>
              {!cancel.all && <WhichOnes after={after(cancel.row)} rest={!!cancel.rest} onChange={(rest) => setCancel({ ...cancel, rest })} />}
              <Field label="A line for them" htmlFor="cb-why" hint="Optional.">
                <Input id="cb-why" value={cancel.why} onChange={(e) => setCancel({ ...cancel, why: e.target.value })} maxLength={500} />
              </Field>
              {paidIn(cancel).length > 0 && (
                <p className="mt-4 text-[13.5px]">
                  {cancel.all ? `${paidIn(cancel).length === 1 ? "1 person" : `${paidIn(cancel).length} people`} paid for this.` : `They paid ${cancel.row.paid!.total}.`} Canceling doesn&apos;t give the money back. Do that from {cancel.all ? <Link href="/outbound/shop?tab=orders" className="text-primary underline underline-offset-2">their orders</Link> : <Link href={`/outbound/shop/orders/${cancel.row.paid!.orderId}`} className="text-primary underline underline-offset-2">their order</Link>}.
                </p>
              )}
              {cancel.all && (
                <label className="mt-4 flex items-start gap-2 text-[13.5px]">
                  <Checkbox className="mt-0.5" checked={cancel.close} onCheckedChange={(c) => setCancel({ ...cancel, close: c === true })} />
                  <span>
                    Keep this time closed
                    <span className="block text-[12.5px] text-muted-foreground">Otherwise the booking page offers it again right away.{waitingFor(cancel.row).length > 0 && (cancel.close ? " People waiting for a place get an email that it's canceled." : " People waiting for a place get an email that it's open.")}</span>
                  </span>
                </label>
              )}
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setCancel(null)}>
                Keep it
              </Button>
              <Button variant="danger" loading={pending} onClick={() => run(() => (cancel.all ? cancelGroupAction(cancel.row.id, cancel.why, !!cancel.close) : cancelBookingAction(cancel.row.id, cancel.why, cancel.row.prospectId, !!cancel.rest)), () => setCancel(null))}>
                {cancel.rest ? `Cancel ${after(cancel.row) + 1} meetings` : "Cancel meeting"}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

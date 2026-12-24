"use client";
import { useState } from "react";
import Link from "next/link";
import { Copy, Lock, MapPin, Phone, Plus, Video } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { DAYS, DAY_LABEL, MEET_HOW, OFFICE_HOURS, type MeetHow } from "@/lib/booking-slots";
import { formatInTz, timeRangeInTz } from "@/lib/dates";
import { QrDialog } from "@/components/crm/qr-dialog";
import { formatPhone } from "@/lib/phone";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { useRun } from "@/lib/use-run";
import { blockAction, cancelBookingAction, finishMeetingAction, unblockAction } from "./actions";
import { BusyCard, type MyCalendar } from "./busy-card";
import { TypeDialog, type TypeRow } from "./type-dialog";

type Row = { id: string; title: string; startsAt: string; endsAt: string; how: string; place: string | null; status: string; answers: { label: string; answer: string }[]; cancelReason: string | null; host: string | null; mine: boolean; prospectId: string | null; who: string | null; company: string | null; phone: string | null };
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

export function BookingsView({ types, upcoming, past, owners, calendars, base, me, tz, canEdit }: { types: TypeRow[]; upcoming: Row[]; past: Row[]; owners: { id: string; name: string; connected: boolean }[]; calendars: MyCalendar[]; base: string; me: string; tz: string; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [type, setType] = useState<TypeRow | null>(null);
  const [qr, setQr] = useState<TypeRow | null>(null);
  const [block, setBlock] = useState<{ title: string; startsAt: string; endsAt: string } | null>(null);
  const [cancel, setCancel] = useState<{ row: Row; why: string } | null>(null);
  const fresh = (): TypeRow => ({ id: undefined, slug: "", name: "", description: "", minutes: 30, stepMinutes: 30, how: "phone", place: "", hostIds: [me], hours: OFFICE_HOURS, bufferMinutes: 0, noticeHours: 4, horizonDays: 30, dailyMax: null, questions: [], reminders: [{ minutes: 1440, channel: "email" }, { minutes: 60, channel: "sms" }], active: true });
  const ask = past.filter((b) => b.status === "booked");
  const old = past.filter((b) => b.status !== "booked");
  const days = [...new Set(upcoming.map((b) => formatInTz(b.startsAt, tz, "yyyy-MM-dd")))];
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error("Couldn't copy. Select the address instead."));

  const line = (b: Row, extra?: React.ReactNode) => {
    const Icon = b.status === "blocked" ? Lock : HOW_ICON[b.how] ?? Phone;
    return (
      <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-[13.5px]">
        <span className="w-32 shrink-0 tabular-nums">{b.status === "booked" && !ask.includes(b) ? timeRangeInTz(b.startsAt, b.endsAt, tz) : b.status === "blocked" ? (formatInTz(b.startsAt, tz, "yyyy-MM-dd") === formatInTz(b.endsAt, tz, "yyyy-MM-dd") ? timeRangeInTz(b.startsAt, b.endsAt, tz) : `To ${formatInTz(b.endsAt, tz, "EEE MMM d")}`) : formatInTz(b.startsAt, tz, "EEE MMM d, h:mm a")}</span>
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={b.status === "blocked" ? "Blocked" : MEET_HOW[b.how as MeetHow]} />
        <span className="min-w-0 flex-1 basis-40">
          {b.prospectId ? (
            <Link href={`/outbound/prospects/${b.prospectId}`} className="font-medium hover:underline">
              {b.who}
            </Link>
          ) : (
            <span className="font-medium">{b.title}</span>
          )}
          <span className="block truncate text-[12.5px] text-muted-foreground">{[b.prospectId ? b.title : null, b.company !== b.who ? b.company : null, !b.mine ? b.host : null, b.cancelReason].filter(Boolean).join(", ")}</span>
        </span>
        {extra}
      </li>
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
                {ask.map((b) =>
                  line(
                    b,
                    canEdit && (
                      <span className="flex gap-1.5">
                        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => finishMeetingAction(b.id, "done", b.prospectId))}>
                          Yes
                        </Button>
                        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => finishMeetingAction(b.id, "no_show", b.prospectId))}>
                          No
                        </Button>
                      </span>
                    ),
                  ),
                )}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="Coming up" />
            {upcoming.length === 0 ? (
              <EmptyState title="Nothing booked" description={types.length ? "Send a booking page link to a prospect, or book one from their record." : "Make a booking page, then put its link in your emails and on your site."} />
            ) : (
              days.map((d) => (
                <section key={d} aria-label={formatInTz(`${d}T12:00:00Z`, "UTC", "EEEE, MMMM d")}>
                  <h3 className="border-b border-t border-border bg-surface-2/50 px-5 py-1.5 text-[12.5px] font-medium text-muted-foreground first:border-t-0">{formatInTz(`${d}T12:00:00Z`, "UTC", "EEEE, MMMM d")}</h3>
                  <ul className="divide-y divide-border">
                    {upcoming
                      .filter((b) => formatInTz(b.startsAt, tz, "yyyy-MM-dd") === d)
                      .map((b) =>
                        line(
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
                              {b.how === "video" && b.place && (
                                <a href={b.place} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "secondary" })}>
                                  Join
                                </a>
                              )}
                              {canEdit && (
                                <Button size="sm" variant="ghost" onClick={() => setCancel({ row: b, why: "" })}>
                                  Cancel
                                </Button>
                              )}
                            </span>
                          ),
                        ),
                      )}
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
                        {t.minutes} minutes, {MEET_HOW[t.how].toLowerCase()}. {span(t)}.
                      </p>
                    </div>
                    {!t.active && <Badge>Off</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" disabled={!t.active} onClick={() => copy(`${base}/b/${t.slug}`, "Link")}>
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

      {qr && <QrDialog url={`${base}/b/${qr.slug}`} name={qr.name} hint="Scanning it opens this booking page." onClose={() => setQr(null)} />}
      {type && <TypeDialog key={type.id ?? "new"} value={type} owners={owners} onClose={() => setType(null)} />}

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

      <Dialog open={!!cancel} onOpenChange={(o) => !o && setCancel(null)}>
        {cancel && (
          <DialogContent size="sm" title={`Cancel ${cancel.row.title}?`} description={`${cancel.row.who} gets an email saying it's canceled.`}>
            <DialogBody>
              <Field label="A line for them" htmlFor="cb-why" hint="Optional.">
                <Input id="cb-why" value={cancel.why} onChange={(e) => setCancel({ ...cancel, why: e.target.value })} maxLength={500} />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setCancel(null)}>
                Keep it
              </Button>
              <Button variant="danger" loading={pending} onClick={() => run(() => cancelBookingAction(cancel.row.id, cancel.why, cancel.row.prospectId), () => setCancel(null))}>
                Cancel meeting
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

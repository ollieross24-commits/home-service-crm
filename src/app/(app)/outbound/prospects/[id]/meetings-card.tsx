"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { SlotPicker } from "@/components/slot-picker";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import { MEET_EVERY_KEYS, MOST_MEETINGS, repeatWords, type MeetEvery } from "@/lib/repeats";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { bookMeetingAction, seriesPreviewAction, teamSlotsAction } from "../../bookings/actions";
import { MoveDialog, type Moving } from "../../bookings/move-dialog";

type Listed = { id: string; typeId: string | null; title: string; startsAt: string; host: string | null; /** How many come after it, when it repeats. */ after: number; more: string | null };
type Type = { id: string; name: string; priced?: boolean; group?: boolean };

/** Meetings coming up with this prospect, and booking one while they're on the phone. */
export function MeetingsCard({ id, who, meetings, types, tz, theirTz, canEdit }: { id: string; who: string; meetings: Listed[]; types: Type[]; tz: string; theirTz: string | null; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [move, setMove] = useState<Moving | null>(null);
  if (!meetings.length && !canEdit) return null;
  return (
    <Card>
      <CardHeader
        title="Meetings"
        actions={
          canEdit && types.length > 0 ? (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              Book one
            </Button>
          ) : undefined
        }
      />
      {meetings.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">
          {types.length ? "Nothing booked." : <>Make a <Link href="/outbound/bookings" className="underline underline-offset-4 hover:text-foreground">booking page</Link> to book meetings here.</>}
        </CardBody>
      ) : (
        <ul className="divide-y divide-border">
          {meetings.map((m) => {
            const { typeId } = m;
            return (
              <li key={m.id} className="flex items-start gap-3 px-5 py-3 text-[13.5px]">
                <div className="min-w-0 flex-1">
                  <Link href="/outbound/bookings" className="font-medium hover:underline">
                    {formatInTz(m.startsAt, tz, "EEE MMM d, h:mm a")}
                  </Link>
                  <p className="text-[12.5px] text-muted-foreground">{[m.title, m.host].filter(Boolean).join(", ")}</p>
                  {m.more && <p className="text-[12.5px] text-muted-foreground">{m.more}</p>}
                </div>
                {canEdit && typeId && (
                  <Button size="sm" variant="ghost" aria-label={`Move ${m.title}, ${formatInTz(m.startsAt, tz, "EEE MMM d")}`} onClick={() => setMove({ ...m, typeId, who, prospectId: id })}>
                    Move
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open && <BookDialog id={id} types={types} tz={tz} theirTz={theirTz} onClose={() => setOpen(false)} />}
      {move && <MoveDialog m={move} tz={tz} onClose={() => setMove(null)} />}
    </Card>
  );
}

function BookDialog({ id, types, tz, theirTz, onClose }: { id: string; types: Type[]; tz: string; theirTz: string | null; onClose: () => void }) {
  const { pending, run } = useRun();
  const [type, setType] = useState(types[0].id);
  const [at, setAt] = useState<string | null>(null);
  const [every, setEvery] = useState<MeetEvery | "">("");
  const [count, setCount] = useState("");
  const load = useCallback((from: string, to: string) => teamSlotsAction(type, from, to), [type]);
  const picked = types.find((t) => t.id === type);
  const most = every ? MOST_MEETINGS[every] : 0;
  const times = Number(count);
  const fine = !!every && Number.isInteger(times) && times >= 2 && times <= most;
  const key = at && fine ? `${type}|${at}|${every}|${times}` : null;
  const [seen, setSeen] = useState<{ key: string; dates: { at: string; free: boolean }[] | null } | null>(null);
  useEffect(() => {
    if (!key || !at || !every) return;
    let live = true;
    // Typing "12" goes by way of "1".
    const wait = setTimeout(() => void seriesPreviewAction({ prospectId: id, typeId: type, at, every, times }).then((dates) => live && setSeen({ key, dates }), () => live && setSeen({ key, dates: null })), 250);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [key, id, type, at, every, times]);
  const dates = key && seen?.key === key ? seen.dates : undefined;
  const free = dates?.filter((d) => d.free).length ?? 0;
  const label = !at ? "Book" : !every ? `Book ${formatInTz(at, tz, "EEE MMM d, h:mm a")}` : free > 1 ? `Book ${free} meetings` : "Book";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Book a meeting" description="They get an email with the time and a link to move it.">
        <DialogBody>
          {types.length > 1 && (
            <Field label="Meeting" htmlFor="mt-type">
              <Select id="mt-type" value={type} onChange={(e) => { setType(e.target.value); setAt(null); if (types.find((t) => t.id === e.target.value)?.group) setEvery(""); }}>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <SlotPicker key={type} load={load} timezone={tz} value={at} onPick={setAt} />
          {picked?.priced && <p className="text-[13.5px] text-muted-foreground">You&apos;re booking this for them, so they aren&apos;t charged. Send them the booking page if they should pay.</p>}
          {at && theirTz && theirTz !== tz && <p className="text-[13.5px]">{formatInTz(at, theirTz, "EEE h:mm a")} for them.</p>}
          {at && !picked?.group && (
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-start gap-3">
              <Field label="Repeat" htmlFor="mt-every">
                <Select id="mt-every" value={every} onChange={(e) => { const v = e.target.value as MeetEvery | ""; setEvery(v); if (v) setCount(String(Math.min(Number(count) || (v === "week" ? 12 : 6), MOST_MEETINGS[v]))); }}>
                  <option value="">Just once</option>
                  {MEET_EVERY_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {repeatWords(k, at, tz)}
                    </option>
                  ))}
                </Select>
              </Field>
              {every && (
                <Field label="How many" htmlFor="mt-times" error={count && !fine ? `From 2 to ${most}` : undefined}>
                  <Input id="mt-times" type="number" inputMode="numeric" min={2} max={most} value={count} onChange={(e) => setCount(e.target.value)} />
                </Field>
              )}
            </div>
          )}
          {key && (
            <div aria-live="polite" className="text-[13.5px]">
              {dates === undefined ? (
                <p className="text-muted-foreground">Checking each date…</p>
              ) : dates === null ? (
                <p className="text-danger">Couldn&apos;t check the dates. Pick the time again.</p>
              ) : !dates[0].free ? (
                <p className="text-danger">Somebody just took that time. Pick another one.</p>
              ) : (
                <>
                  <p>{free === dates.length ? "Every date is free." : `${dates.length - free} of ${dates.length} dates ${dates.length - free === 1 ? "isn't" : "aren't"} free, so ${dates.length - free === 1 ? "that one is" : "those are"} left out.`}</p>
                  <ul className="mt-2 grid max-h-48 grid-cols-2 gap-x-6 gap-y-1 overflow-y-auto tabular-nums sm:grid-cols-3" tabIndex={0} aria-label="Dates">
                    {dates.map((d) => (
                      <li key={d.at} className={cn(!d.free && "text-muted-foreground line-through")}>
                        {formatInTz(d.at, tz, "EEE MMM d")}
                        {!d.free && <span className="sr-only">, not free</span>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!at || (!!every && !(dates && dates[0].free))} onClick={() => run(() => bookMeetingAction(id, type, at!, every ? { every, times } : null), onClose)}>
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

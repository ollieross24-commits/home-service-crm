"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { SlotPicker } from "@/components/slot-picker";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { bookMeetingAction, teamSlotsAction } from "../../bookings/actions";

/** Meetings coming up with this prospect, and booking one while they're on the phone. */
export function MeetingsCard({ id, meetings, types, tz, theirTz, canEdit }: { id: string; meetings: { id: string; title: string; startsAt: string; host: string | null }[]; types: { id: string; name: string; priced?: boolean }[]; tz: string; theirTz: string | null; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(types[0]?.id ?? "");
  const [at, setAt] = useState<string | null>(null);
  const load = useCallback((from: string, to: string) => teamSlotsAction(type, from, to), [type]);
  if (!meetings.length && !canEdit) return null;
  return (
    <Card>
      <CardHeader
        title="Meetings"
        actions={
          canEdit && types.length > 0 ? (
            <Button size="sm" variant="secondary" onClick={() => { setAt(null); setOpen(true); }}>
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
          {meetings.map((m) => (
            <li key={m.id} className="px-5 py-3 text-[13.5px]">
              <Link href="/outbound/bookings" className="font-medium hover:underline">
                {formatInTz(m.startsAt, tz, "EEE MMM d, h:mm a")}
              </Link>
              <p className="text-[12.5px] text-muted-foreground">{[m.title, m.host].filter(Boolean).join(", ")}</p>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Book a meeting" description="They get an email with the time and a link to move it.">
          <DialogBody>
            {types.length > 1 && (
              <Field label="Meeting" htmlFor="mt-type">
                <Select id="mt-type" value={type} onChange={(e) => { setType(e.target.value); setAt(null); }}>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <SlotPicker key={type} load={load} timezone={tz} value={at} onPick={setAt} />
            {types.find((t) => t.id === type)?.priced && <p className="text-[13.5px] text-muted-foreground">You&apos;re booking this for them, so they aren&apos;t charged. Send them the booking page if they should pay.</p>}
            {at && theirTz && theirTz !== tz && <p className="text-[13.5px]">{formatInTz(at, theirTz, "EEE h:mm a")} for them.</p>}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={pending} disabled={!at} onClick={() => run(() => bookMeetingAction(id, type, at!), () => setOpen(false))}>
              {at ? `Book ${formatInTz(at, tz, "EEE MMM d, h:mm a")}` : "Book"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

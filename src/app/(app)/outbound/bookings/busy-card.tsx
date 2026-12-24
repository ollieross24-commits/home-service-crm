"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, CalendarX2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { TimeAgo } from "@/components/ui/time-ago";
import { useRun } from "@/lib/use-run";
import { addCalendarAction, removeCalendarAction } from "./actions";

export type MyCalendar = { id: string; host: string; name: string | null; unread: number; readAt: string; error: string | null };

/** Your own calendars from somewhere else. Times you're busy there aren't offered on booking pages. */
export function BusyCard({ calendars }: { calendars: MyCalendar[] }) {
  const { pending, run } = useRun();
  const [adding, setAdding] = useState(false);
  return (
    <Card id="busy">
      <CardHeader title="Your other calendars" />
      {calendars.length > 0 && (
        <ul className="divide-y divide-border">
          {calendars.map((c) => (
            <li key={c.id} className="flex items-start gap-3 px-5 py-3 text-[13.5px]">
              {c.error ? <CalendarX2 className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden /> : <CalendarCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{c.name ?? c.host}</p>
                <p className="text-[12.5px] text-muted-foreground">
                  {c.error ? <span className="text-danger">{c.error} </span> : null}
                  Last read <TimeAgo date={c.readAt} />.
                  {c.unread > 0 && ` ${c.unread === 1 ? "One repeating event has" : `${c.unread} repeating events have`} a pattern Squall can't follow, so block that time here.`}
                </p>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Disconnect ${c.name ?? c.host}`} disabled={pending} onClick={() => run(() => removeCalendarAction(c.id))}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <CardBody className={calendars.length ? "border-t border-border" : undefined}>
        <p className="text-[13.5px] text-muted-foreground">{calendars.length ? "Nobody can book you while you're busy in these." : "Connect your Google, Apple or Outlook calendar, so nobody can book you while you're busy there."}</p>
        <Button size="sm" variant="secondary" className="mt-3" onClick={() => setAdding(true)}>
          {calendars.length ? "Connect another" : "Connect a calendar"}
        </Button>
      </CardBody>
      {adding && <Connect onClose={() => setAdding(false)} />}
    </Card>
  );
}

const WHERE = {
  Google: "On a computer, open Google Calendar settings and choose your calendar on the left. Under Integrate calendar, copy the Secret address in iCal format.",
  Outlook: "In Outlook on the web, open Settings, Calendar, Shared calendars. Under Publish a calendar, choose yours, publish it, and copy the ICS link.",
  Apple: "In the Calendar app, tap the info button beside an iCloud calendar and turn on Public Calendar. Then share the link and copy it. Anyone who has that link can see the calendar.",
};

function Connect({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Connect a calendar" description="Squall reads when you're busy and nothing else. Changes there show up here within minutes, or later if your calendar is slow to pass them on.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const r = await addCalendarAction(url);
              if (!r.ok) return setError(r.fieldErrors?.url?.[0] ?? r.message ?? "That didn't work. Try again.");
              toast.success(r.message ?? "Calendar connected");
              router.refresh();
              onClose();
            });
          }}
        >
          <DialogBody className="space-y-4">
            <Field label="Private calendar address" htmlFor="cal-url" error={error ? [error] : undefined} hint="Treat it like a password. It's stored encrypted and never shown again.">
              <Input id="cal-url" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} maxLength={1200} autoComplete="off" spellCheck={false} placeholder="https://" />
            </Field>
            <dl className="space-y-3 text-[13.5px]">
              {Object.entries(WHERE).map(([k, how]) => (
                <div key={k}>
                  <dt className="font-medium">{k}</dt>
                  <dd className="text-muted-foreground">{how}</dd>
                </div>
              ))}
            </dl>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending} disabled={!url.trim()}>
              Connect
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

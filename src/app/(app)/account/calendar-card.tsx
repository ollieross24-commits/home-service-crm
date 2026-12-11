"use client";
import { useState, useTransition } from "react";
import { CalendarSync, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CopyField } from "../settings/quote-form/copy-field";
import { makeCalendarLinkAction, stopCalendarLinkAction } from "./calendar-actions";

/** A private link that puts this person's booked jobs in Google, Apple or Outlook Calendar. */
export function CalendarCard({ initialUrl, technician }: { initialUrl: string | null; technician: boolean }) {
  const [url, setUrl] = useState(initialUrl);
  const [pending, start] = useTransition();
  const make = () =>
    start(async () => {
      if (url && !confirm("Make a new link? The old one stops working, so add the new one to your calendar again.")) return;
      const r = await makeCalendarLinkAction();
      const next = (r.data as { url?: string } | undefined)?.url;
      if (r.ok && next) {
        setUrl(next);
        toast.success(r.message ?? "Done");
      } else toast.error(r.message ?? "Couldn't make a link");
    });
  const stop = () =>
    start(async () => {
      const r = await stopCalendarLinkAction();
      if (r.ok) {
        setUrl(null);
        toast.success(r.message ?? "Done");
      } else toast.error(r.message ?? "Couldn't turn it off");
    });
  return (
    <Card>
      <CardHeader
        title="Jobs in my phone's calendar"
        description={technician ? "See your booked jobs in Google, Apple or Outlook Calendar. New and moved jobs update on their own." : "See booked jobs in Google, Apple or Outlook Calendar. New and moved jobs update on their own."}
        actions={<CalendarSync className="size-5 text-muted-foreground" aria-hidden />}
      />
      <CardBody className="space-y-3 text-[13.5px]">
        {url ? (
          <>
            <CopyField label="Calendar link" value={url} />
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <strong className="font-medium text-foreground">Google Calendar:</strong> Other calendars, then From URL, then paste the link.
              </li>
              <li>
                <strong className="font-medium text-foreground">iPhone or Mac:</strong> Settings, Calendar, Accounts, Add Subscribed Calendar, then paste the link.
              </li>
              <li>Calendars refresh every few hours, so a change can take a while to show. Prices and private notes are never included. Keep the link private.</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={make} loading={pending}>
                <RefreshCw /> Make a new link
              </Button>
              <Button size="sm" variant="ghost" onClick={stop} loading={pending}>
                Turn off
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-muted-foreground">Make a private link, then add it to your calendar app once.</p>
            <Button size="sm" onClick={make} loading={pending}>
              Make my calendar link
            </Button>
          </>
        )}
      </CardBody>
    </Card>
  );
}

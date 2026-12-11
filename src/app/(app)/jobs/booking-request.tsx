"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, Mail, MessageSquare, Phone, X } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { bookingMessage, windowSentence } from "@/lib/booking-windows";
import { fmtTz, isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { confirmBookingRequestAction, declineBookingRequestAction } from "./actions";

type Done = { kind: "confirmed" | "other_time" | "declined"; newWhen: string | null };

/**
 * Confirm, move or decline a time a customer asked for online. Nothing is sent to them: once it's answered, the owner
 * gets a text or email ready to send from their own phone or mail app.
 */
export function BookingRequestActions({
  jobId,
  tz,
  company,
  first,
  phone,
  email,
  requestedStart,
  windowMinutes,
  showContact = true,
}: {
  jobId: string;
  tz: string;
  company: string;
  first: string;
  /** E.164, for call and text links. */
  phone: string | null;
  email: string | null;
  requestedStart: string;
  windowMinutes: number;
  showContact?: boolean;
}) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [picking, setPicking] = useState(false);
  const [when, setWhen] = useState(isoToLocalInput(requestedStart, tz));
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const asked = windowSentence(requestedStart, windowMinutes, tz);

  const answer = (kind: Done["kind"], go: () => ReturnType<typeof confirmBookingRequestAction>, newWhen: string | null = null) =>
    run(async () => {
      const r = await go();
      if (r.ok) {
        setProblem(null);
        setDone({ kind, newWhen });
        toast.success(kind === "declined" ? "Request declined" : "Booked");
      } else setProblem(r.message ?? "That didn't work. Try again.");
    });

  const otherIso = localInputToIso(when, tz);
  const bookOther = (override: boolean) => {
    if (!otherIso) return setProblem("Pick a day and time.");
    answer("other_time", () => confirmBookingRequestAction({ id: jobId, startsAt: otherIso, override }), fmtTz(otherIso, tz, "EEEE, MMMM d 'at' h:mm a"));
  };

  const words = { first, company, when: asked };
  const send = (message: string) => ({
    sms: phone ? `sms:${phone}?&body=${encodeURIComponent(message)}` : null,
    mail: email ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Your booking with ${company}`)}&body=${encodeURIComponent(message)}` : null,
    tel: phone ? `tel:${phone}` : null,
  });

  if (done) {
    const message = done.kind === "confirmed" ? bookingMessage("confirmed", words) : done.kind === "declined" ? bookingMessage("declined", words) : `${bookingMessage("other_time", words)}${done.newWhen}. Does that work?`;
    const l = send(message);
    return (
      <div className="space-y-2.5 rounded-lg border border-success/40 bg-success-soft px-4 py-3" role="status">
        <p className="flex items-center gap-2 text-[14px] font-medium">
          <Check className="size-4" aria-hidden />
          {done.kind === "declined" ? "Declined." : done.kind === "confirmed" ? "Confirmed." : "Booked for the new time."} Let {first || "them"} know:
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {l.sms && (
            <a href={l.sms} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              <MessageSquare /> Text
            </a>
          )}
          {l.mail && (
            <a href={l.mail} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              <Mail /> Email
            </a>
          )}
          {l.tel && (
            <a href={l.tel} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              <Phone /> Call
            </a>
          )}
          <Button size="sm" variant="ghost" onClick={() => router.refresh()}>
            Done
          </Button>
        </div>
        <p className="text-[12.5px] text-muted-foreground">Text and Email open your own phone or mail app with a note you can change. Nothing is sent for you.</p>
      </div>
    );
  }

  const check = send(bookingMessage("checking", words));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button loading={pending && !picking} disabled={pending} onClick={() => answer("confirmed", () => confirmBookingRequestAction({ id: jobId }))}>
          <Check /> Confirm this time
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
          <CalendarClock /> Pick another time
        </Button>
        <Button variant="danger-ghost" disabled={pending} onClick={() => confirm("Decline this request? The time is freed up and the job stays unscheduled.") && answer("declined", () => declineBookingRequestAction(jobId))}>
          <X /> Decline
        </Button>
      </div>
      {picking && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface px-3 py-3">
          <label className="text-[13px] font-medium">
            New start time
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1 w-auto" />
          </label>
          <Button loading={pending && picking} disabled={pending} onClick={() => bookOther(false)}>
            Book this time
          </Button>
          {problem && /book anyway/i.test(problem) && (
            <Button variant="secondary" disabled={pending} onClick={() => bookOther(true)}>
              Book anyway
            </Button>
          )}
        </div>
      )}
      {problem && (
        <p className="text-[13px] text-danger" role="alert">
          {problem}
        </p>
      )}
      {showContact && (check.sms || check.mail || check.tel) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
          Check with {first || "them"} first:
          {check.sms && (
            <a href={check.sms} className="font-medium text-primary hover:underline">
              Text
            </a>
          )}
          {check.tel && (
            <a href={check.tel} className="font-medium text-primary hover:underline">
              Call
            </a>
          )}
          {check.mail && (
            <a href={check.mail} className="font-medium text-primary hover:underline">
              Email
            </a>
          )}
        </p>
      )}
    </div>
  );
}

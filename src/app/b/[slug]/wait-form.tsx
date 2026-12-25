"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { EmailInput } from "@/components/email-input";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { adClick } from "@/lib/ad-clicks";
import { formatInTz } from "@/lib/dates";
import { joinWaitlistAction } from "../actions";
import type { Known } from "./booking-flow";

/** For a time that's full: who to email when a place opens. */
export function WaitForm({ slug, at, tz, orgName, paid, known, onChange, onGone }: { slug: string; at: string; tz: string; orgName: string; paid: boolean; known: Known; onChange: () => void; /** A place opened meanwhile, or the time can't be had any more. */ onGone: (why: string) => void }) {
  const [pending, start] = useTransition();
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const done = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (sent) done.current?.focus();
  }, [sent]);
  const when = formatInTz(at, tz, "EEEE, MMMM d 'at' h:mm a");

  if (sent)
    return (
      <div className="max-w-lg space-y-4 text-[15px]">
        <h2 ref={done} tabIndex={-1} className="text-[20px] font-semibold tracking-tight outline-none">
          You&apos;re on the waitlist
        </h2>
        <p>{when}</p>
        <p className="text-muted-foreground">
          We sent an email to <span className="break-words text-foreground">{sent}</span> with a link to see where it stands or take yourself off the list. When a place opens, everybody waiting gets an email, and the first to take it has it.
        </p>
        <Button variant="secondary" onClick={onChange}>
          See other times
        </Button>
      </div>
    );

  return (
    <form
      className="max-w-lg space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const s = (k: string) => String(fd.get(k) ?? "").trim();
        start(async () => {
          setErrs({});
          setMsg(null);
          const r = await joinWaitlistAction(slug, { at, timezone: tz, name: s("name"), company: s("company"), email: s("email"), click: adClick(), site: s("site") });
          if (r.ok) return setSent(s("email"));
          if ((r.data as { taken?: boolean } | undefined)?.taken) return onGone(r.message!);
          setMsg(r.message ?? "That didn't work. Try again.");
          setErrs(r.fieldErrors ?? {});
        });
      }}
    >
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border-strong px-4 py-3">
        <div>
          <p className="text-[15px] font-medium">{when}</p>
          <p className="text-[13.5px] text-muted-foreground">Full right now. We&apos;ll email you when a place opens.{paid && " You pay when you take it."}</p>
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onChange}>
          Change
        </Button>
      </div>
      {msg && <Alert tone="danger">{msg}</Alert>}
      <Field label="Your name" htmlFor="wl-name" required error={errs.name}>
        <Input id="wl-name" name="name" autoComplete="name" defaultValue={known?.name ?? ""} maxLength={80} autoFocus />
      </Field>
      <Field label="Business name" htmlFor="wl-company">
        <Input id="wl-company" name="company" autoComplete="organization" defaultValue={known?.company ?? ""} maxLength={120} />
      </Field>
      <Field label="Email" htmlFor="wl-email" required error={errs.email}>
        <EmailInput id="wl-email" name="email" autoComplete="email" defaultValue={known?.email ?? ""} maxLength={200} />
      </Field>
      <div className="hidden" aria-hidden>
        <label>
          Leave this empty <input name="site" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
        Join the waitlist
      </Button>
      <p className="text-[13px] text-muted-foreground">{orgName} gets these details and may reply about this meeting.</p>
    </form>
  );
}

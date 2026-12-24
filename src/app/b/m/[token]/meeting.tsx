"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { SlotPicker } from "@/components/slot-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatInTz } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { useRun } from "@/lib/use-run";
import { forgetTyped } from "../../[slug]/booking-flow";
import { cancelMeetingAction, moveMeetingAction, moveSlotsAction } from "../../actions";

type M = { title: string; startsAt: string; past: boolean; how: "phone" | "video" | "in_person"; place: string | null; status: string; timezone: string; host: string | null; phone: string | null; canMove: boolean; again: string | null; orgName: string; orgPhone: string | null; paid: { total: string; refunded: string | null; terms: string | null } | null };

export function Meeting({ token, m }: { token: string; m: M }) {
  const { pending, run } = useRun();
  const [mode, setMode] = useState<"move" | "cancel" | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  const load = useCallback((from: string, to: string) => moveSlotsAction(token, from, to), [token]);
  useEffect(forgetTyped, []);
  const off = m.status === "canceled";
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{off ? "This meeting is canceled" : m.past ? "This meeting has passed" : "You're booked"}</h1>
        <p className={`mt-3 text-[18px] ${off ? "text-muted-foreground line-through" : ""}`}>{formatInTz(m.startsAt, m.timezone, "EEEE, MMMM d 'at' h:mm a")}</p>
        <p className="mt-1 text-[15px] text-muted-foreground">
          {m.title}
          {m.host ? ` with ${m.host}` : ""}, {m.timezone.split("/").at(-1)!.replaceAll("_", " ")} time
        </p>
        {!off && !m.past && (
          <p className="mt-4 break-words text-[15px]">
            {m.how === "video" && m.place ? (
              <a href={m.place} className="text-primary underline underline-offset-4" rel="noreferrer">
                Join the video call
              </a>
            ) : m.how === "in_person" ? (
              m.place
            ) : m.phone ? (
              `We'll call you at ${m.phone}.`
            ) : (
              "We'll call you."
            )}
          </p>
        )}
        {m.paid && <p className="mt-4 text-[15px] text-muted-foreground">{m.paid.refunded ? `You paid ${m.paid.total}, and ${m.paid.refunded === m.paid.total ? "all of it" : m.paid.refunded} was refunded.` : `You paid ${m.paid.total}.`}</p>}
      </div>
      {off || m.past ? (
        m.again && (
          <Link href={`/b/${m.again}`} className={buttonVariants({ size: "lg" })}>
            Book another time
          </Link>
        )
      ) : (
        <div className="flex flex-wrap gap-2 border-t border-border pt-5">
          <a href={`/b/m/${token}/ics`} className={buttonVariants({ variant: "secondary" })}>
            Add to calendar
          </a>
          {m.canMove && (
            <Button variant="secondary" aria-expanded={mode === "move"} onClick={() => setMode(mode === "move" ? null : "move")}>
              Move it
            </Button>
          )}
          <Button variant="ghost" aria-expanded={mode === "cancel"} onClick={() => setMode(mode === "cancel" ? null : "cancel")}>
            Cancel it
          </Button>
        </div>
      )}
      {mode === "move" && (
        <div className="space-y-5">
          <SlotPicker load={load} timezone={m.timezone} value={at} onPick={setAt} />
          <Button size="lg" loading={pending} disabled={!at} onClick={() => run(() => moveMeetingAction(token, at!), () => { setMode(null); setAt(null); })}>
            {at ? `Move to ${formatInTz(at, m.timezone, "EEE MMM d, h:mm a")}` : "Pick a new time"}
          </Button>
        </div>
      )}
      {mode === "cancel" && (
        <form className="max-w-md space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => cancelMeetingAction(token, why), () => setMode(null)); }}>
          {m.paid && !m.paid.refunded && (
            <div className="text-[14.5px]">
              <p>Canceling doesn&apos;t send your money back by itself. Ask {m.orgName} about a refund.</p>
              {m.paid.terms && <p className="mt-1.5 whitespace-pre-wrap text-muted-foreground">{m.paid.terms}</p>}
            </div>
          )}
          <Field label="Anything we should know?" htmlFor="mc-why" hint="Optional.">
            <Input id="mc-why" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} />
          </Field>
          <Button type="submit" variant="danger" loading={pending}>
            Cancel the meeting
          </Button>
        </form>
      )}
      {m.orgPhone && !off && (
        <p className="text-[13.5px] text-muted-foreground">
          Questions? Call <a href={`tel:${m.orgPhone}`} className="underline underline-offset-4">{formatPhone(m.orgPhone)}</a>.
        </p>
      )}
    </div>
  );
}

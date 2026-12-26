"use client";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { shiftIsoDay, todayIso } from "@/lib/dates";
import { OUTCOMES, OUTCOME_INFO, type Outcome } from "@/lib/outbound";
import { localInputToIso } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import { logCallAction } from "./actions";

/** Soft outcomes need nothing more, so one tap logs them and moves on. */
const INSTANT: Outcome[] = ["no_answer", "voicemail", "gatekeeper"];

const TONE: Record<string, string> = {
  muted: "border-border-strong bg-surface hover:bg-surface-2",
  info: "border-info/40 bg-info-soft/50 hover:bg-info-soft",
  warning: "border-warning/50 bg-warning-soft/50 hover:bg-warning-soft",
  success: "border-success/40 bg-success-soft/60 hover:bg-success-soft",
  danger: "border-danger/30 bg-danger-soft/40 hover:bg-danger-soft",
};

/**
 * What's being written down about one call. Kept apart from the panel, so the dialer can show the same note and
 * choice on the page and in the floating call window.
 */
export function useCallLog({ prospectId, tz, onLogged }: { prospectId: string; tz: string; onLogged: (outcome: Outcome) => void }) {
  const [pending, start] = useTransition();
  const [pick, setPick] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  const [when, setWhen] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [setup, setSetup] = useState("");
  const [monthly, setMonthly] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setPick(null);
    setNote("");
    setWhen(null);
    setCustom("");
    setSetup("");
    setMonthly("");
    setError(null);
  };
  const fail = (message: string) => {
    setError(message);
    toast.error(message);
  };

  const at = (days: number, hour = 10) => localInputToIso(`${shiftIsoDay(todayIso(tz), days)}T${String(hour).padStart(2, "0")}:00`, tz);
  const chips: { label: string; iso: string | null }[] = [
    { label: "Tomorrow 10 AM their time", iso: at(1) },
    { label: "In 3 days", iso: at(3) },
    { label: "Next week", iso: at(7) },
  ];

  const submit = (outcome: Outcome) =>
    start(async () => {
      setError(null);
      const cb = outcome === "callback" ? when : null;
      if (outcome === "callback" && !cb) {
        fail("Pick when to call back.");
        return;
      }
      const r = await logCallAction(prospectId, outcome, note, cb, outcome === "meeting" ? { setupFee: setup || undefined, monthly: monthly || undefined } : undefined);
      if (!r.ok) {
        fail(r.message ?? "Couldn't log that.");
        return;
      }
      reset();
      onLogged(outcome);
    });

  return { pending, pick, setPick, note, setNote, when, setWhen, custom, setCustom, setup, setSetup, monthly, setMonthly, error, reset, chips, submit, tz };
}
export type CallLog = ReturnType<typeof useCallLog>;

export function LogPanel({ prospectId, tz, disabled, onLogged }: { prospectId: string; tz: string; disabled?: boolean; onLogged: (outcome: Outcome) => void }) {
  return <LogFields log={useCallLog({ prospectId, tz, onLogged })} disabled={disabled} />;
}

/** `showError` is for the floating call window, where the page's own messages can't be seen. */
export function LogFields({ log, disabled, showError }: { log: CallLog; disabled?: boolean; showError?: boolean }) {
  const { pending, pick, setPick, note, setNote, when, setWhen, custom, setCustom, setup, setSetup, monthly, setMonthly, error, chips, submit, tz } = log;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {OUTCOMES.map((o) => (
          <button
            key={o}
            type="button"
            disabled={disabled || pending}
            aria-pressed={pick === o}
            onClick={() => (INSTANT.includes(o) ? submit(o) : setPick(o))}
            className={cn("rounded-lg border px-3 py-2.5 text-left transition-[background-color,box-shadow] active:scale-[0.98] disabled:opacity-50", TONE[OUTCOME_INFO[o].tone], pick === o && "ring-2 ring-primary")}
          >
            <span className="block text-body font-medium">{OUTCOME_INFO[o].label}</span>
            <span className="block text-caption text-muted-foreground">{OUTCOME_INFO[o].hint}</span>
          </button>
        ))}
      </div>
      <Field label="Call note" htmlFor="lp-note">
        <Textarea id="lp-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="What did they say?" />
      </Field>
      {pick === "callback" && (
        <div className="space-y-2 rounded-lg border border-border bg-surface-2/50 p-3">
          <p className="text-small font-medium">Call back when? (their local time)</p>
          <div className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <Button key={c.label} type="button" size="sm" variant={when === c.iso ? "primary" : "secondary"} onClick={() => { setWhen(c.iso); setCustom(""); }}>
                {c.label}
              </Button>
            ))}
          </div>
          <Input
            type="datetime-local"
            aria-label="Pick a day and time"
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              setWhen(localInputToIso(e.target.value, tz));
            }}
          />
        </div>
      )}
      {pick === "meeting" && (
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface-2/50 p-3">
          <p className="col-span-2 text-small font-medium">What might this be worth? (optional)</p>
          <Field label="Setup fee" htmlFor="lp-setup">
            <Input id="lp-setup" inputMode="decimal" value={setup} onChange={(e) => setSetup(e.target.value)} placeholder="1500" />
          </Field>
          <Field label="Monthly" htmlFor="lp-monthly">
            <Input id="lp-monthly" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="500" />
          </Field>
        </div>
      )}
      {showError && error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      {pick && (
        <Button className="w-full" size="lg" disabled={pending || disabled} onClick={() => submit(pick)}>
          {pending && <Loader2 className="animate-spin" />} Save: {OUTCOME_INFO[pick].label}
        </Button>
      )}
    </div>
  );
}

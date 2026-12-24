"use client";
import { useCallback, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SlotPicker } from "@/components/slot-picker";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import type { Question } from "@/lib/booking-slots";
import { formatInTz } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { bookAction, slotsAction } from "../actions";

type T = { slug: string; name: string; how: string; questions: Question[]; texts: boolean; horizonDays: number };
type Known = { name: string | null; email: string | null; phone: string | null; company: string } | null;

const never = () => () => {};
/** The visitor's own time zone, once the page is running in their browser. */
export function useZone(fallback: string) {
  return useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone || fallback, () => null);
}
const zoneName = (tz: string) => tz.split("/").at(-1)!.replaceAll("_", " ");

export function BookingFlow({ type, orgName, orgTimezone, known, prospect }: { type: T; orgName: string; orgTimezone: string; known: Known; prospect: string | null }) {
  const router = useRouter();
  const tz = useZone(orgTimezone);
  const [at, setAt] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [round, setRound] = useState(0);
  const [pending, start] = useTransition();
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [textOk, setTextOk] = useState(false);
  const load = useCallback((from: string, to: string) => slotsAction(type.slug, from, to), [type.slug]);
  if (!tz) return <p className="text-[14px] text-muted-foreground">Looking for free times…</p>;

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    start(async () => {
      setErrs({});
      setMsg(null);
      const r = await bookAction(type.slug, { at: at!, timezone: tz, name: s("name"), company: s("company"), email: s("email"), phone: s("phone"), textOk, answers: Object.fromEntries(type.questions.map((q) => [q.id, s(`q_${q.id}`)])), prospect: prospect ?? undefined, site: s("site") });
      const d = r.data as { token?: string | null; taken?: boolean } | undefined;
      if (r.ok) {
        if (d?.token) router.push(`/b/m/${d.token}`);
        return;
      }
      setMsg(r.message ?? "That didn't work. Try again.");
      setErrs(r.fieldErrors ?? {});
      if (d?.taken) {
        setAt(null);
        setForm(false);
        setRound((n) => n + 1);
      }
    });
  };

  if (!form || !at)
    return (
      <div className="space-y-6">
        {msg && <Alert tone="warning">{msg}</Alert>}
        <SlotPicker key={round} load={load} timezone={tz} value={at} onPick={setAt} horizonDays={type.horizonDays} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-[13.5px] text-muted-foreground">Times are in {zoneName(tz)} time.</p>
          <Button size="lg" disabled={!at} onClick={() => { setMsg(null); setForm(true); }}>
            {at ? `Continue with ${formatInTz(at, tz, "h:mm a")}` : "Pick a time"}
          </Button>
        </div>
      </div>
    );

  return (
    <form className="max-w-lg space-y-4" onSubmit={submit} noValidate>
      <div className="flex items-center justify-between gap-3 rounded-lg bg-primary-soft px-4 py-3 text-primary-soft-foreground">
        <p className="text-[15px] font-medium">{formatInTz(at, tz, "EEEE, MMMM d 'at' h:mm a")}</p>
        <Button type="button" size="sm" variant="ghost" onClick={() => setForm(false)}>
          Change
        </Button>
      </div>
      {msg && <Alert tone="danger">{msg}</Alert>}
      <Field label="Your name" htmlFor="bk-name" required error={errs.name}>
        <Input id="bk-name" name="name" autoComplete="name" defaultValue={known?.name ?? ""} maxLength={80} autoFocus />
      </Field>
      <Field label="Business name" htmlFor="bk-company">
        <Input id="bk-company" name="company" autoComplete="organization" defaultValue={known?.company ?? ""} maxLength={120} />
      </Field>
      <Field label="Email" htmlFor="bk-email" required error={errs.email}>
        <Input id="bk-email" name="email" type="email" autoComplete="email" defaultValue={known?.email ?? ""} maxLength={200} />
      </Field>
      <Field label="Phone" htmlFor="bk-phone" required={type.how === "phone"} error={errs.phone} hint={type.how === "phone" ? "The number we'll call." : undefined}>
        <Input id="bk-phone" name="phone" type="tel" autoComplete="tel" defaultValue={known?.phone ? formatPhone(known.phone) : ""} maxLength={30} />
      </Field>
      {type.questions.map((q) => (
        <Field key={q.id} label={q.label} htmlFor={`bk-${q.id}`} required={q.required} error={errs[`q_${q.id}`]}>
          <Textarea id={`bk-${q.id}`} name={`q_${q.id}`} rows={2} maxLength={2000} />
        </Field>
      ))}
      <div className="hidden" aria-hidden>
        <label>
          Leave this empty <input name="site" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {type.texts && (
        <label className="flex items-start gap-2.5 text-[14px]">
          <Checkbox checked={textOk} onCheckedChange={(c) => setTextOk(c === true)} className="mt-0.5" /> Text me a reminder about this meeting
        </label>
      )}
      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
        Book it
      </Button>
      <p className="text-[13px] text-muted-foreground">{orgName} gets these details and may reply about your meeting.</p>
    </form>
  );
}

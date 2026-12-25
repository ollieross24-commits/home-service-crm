"use client";
import { useCallback, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BookingPrice } from "@/components/booking-price";
import { SlotPicker, type Place } from "@/components/slot-picker";
import { Button } from "@/components/ui/button";
import { EmailInput } from "@/components/email-input";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { adClick } from "@/lib/ad-clicks";
import type { Question } from "@/lib/booking-slots";
import { formatInTz } from "@/lib/dates";
import { goPay } from "@/lib/go-pay";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { bookAction, slotsAction } from "../actions";
import { WaitForm } from "./wait-form";

type T = { slug: string; name: string; how: string; questions: Question[]; texts: boolean; horizonDays: number };
export type Known = { name: string | null; email: string | null; phone: string | null; company: string } | null;

/**
 * What they typed, kept in this tab only, for when they come back from the payment page to pick another time. Gone after
 * a while and once it's booked, so the next person on a shared computer doesn't see it.
 */
type Typed = Record<string, string>;
const KEPT = "booking-typed";
const KEEP_MS = 40 * 60_000;
function keep(slug: string, v: Typed) {
  try {
    sessionStorage.setItem(KEPT, JSON.stringify({ slug, v, at: Date.now() }));
  } catch {
    // Private windows can refuse. They type it again.
  }
}
function kept(slug: string): Typed {
  try {
    const x = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as { slug?: string; v?: Typed; at?: number } | null;
    return x?.slug === slug && x.v && Date.now() - (x.at ?? 0) < KEEP_MS ? x.v : {};
  } catch {
    return {};
  }
}
export function forgetTyped() {
  try {
    sessionStorage.removeItem(KEPT);
  } catch {
    // Nothing was kept either.
  }
}

const never = () => () => {};
/** The visitor's own time zone, once the page is running in their browser. */
export function useZone(fallback: string) {
  return useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone || fallback, () => null);
}
const zoneName = (tz: string) => tz.split("/").at(-1)!.replaceAll("_", " ");

export function BookingFlow({ type, price, orgName, orgTimezone, known, prospect, asked = null }: { type: T; price: BookingPrice | null; orgName: string; orgTimezone: string; known: Known; prospect: string | null; /** The time their link was for, or "gone" when it can't be had any more. */ asked?: Place | "gone" | null }) {
  const router = useRouter();
  const tz = useZone(orgTimezone);
  const link = asked === "gone" ? null : asked;
  const [at, setAt] = useState<string | null>(link?.at ?? null);
  /** Nothing left at that time, so they can only wait for a place. */
  const [full, setFull] = useState(link?.left === 0);
  const [form, setForm] = useState(!!link);
  const [round, setRound] = useState(0);
  const [pending, start] = useTransition();
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(asked === "gone" ? "That time can't be booked any more. Pick another one." : null);
  const [textOk, setTextOk] = useState(false);
  const [typed, setTyped] = useState<Typed>({});
  const load = useCallback((from: string, to: string) => slotsAction(type.slug, from, to), [type.slug]);
  const money = (n: number) => formatMoney(n, price?.currency);
  if (!tz) return <p className="text-[14px] text-muted-foreground">Looking for free times…</p>;

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    const all = Object.fromEntries([...fd].flatMap(([k, x]) => (typeof x === "string" && k !== "site" ? [[k, x]] : [])));
    start(async () => {
      setErrs({});
      setMsg(null);
      const r = await bookAction(type.slug, { at: at!, timezone: tz, name: s("name"), company: s("company"), email: s("email"), phone: s("phone"), textOk, answers: Object.fromEntries(type.questions.map((q) => [q.id, s(`q_${q.id}`)])), prospect: prospect ?? undefined, click: adClick(), site: s("site"), total: price?.totalCents });
      const d = r.data as { token?: string | null; url?: string; taken?: boolean; stale?: boolean } | undefined;
      if (r.ok) {
        if (d?.url) {
          keep(type.slug, all);
          goPay(d.url);
        } else if (d?.token) router.push(`/b/m/${d.token}`);
        return;
      }
      setTyped(all);
      if (d?.stale) router.refresh();
      setMsg(r.message ?? "That didn't work. Try again.");
      setErrs(r.fieldErrors ?? {});
      if (d?.taken) again(r.message!);
    });
  };

  const again = (why: string) => {
    setMsg(why);
    setAt(null);
    setForm(false);
    setRound((n) => n + 1);
  };
  if (form && at && full) return <WaitForm slug={type.slug} at={at} tz={tz} orgName={orgName} paid={!!price} known={known} onChange={() => setForm(false)} onGone={again} />;

  if (!form || !at)
    return (
      <div className="space-y-6">
        {msg && <Alert tone="warning">{msg}</Alert>}
        <SlotPicker key={round} load={load} timezone={tz} value={at} onPick={(iso, left) => { setAt(iso); setFull(left === 0); }} horizonDays={type.horizonDays} start={link?.at} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-[13.5px] text-muted-foreground">Times are in {zoneName(tz)} time.</p>
          <Button size="lg" disabled={!at} onClick={() => { setMsg(null); setTyped((x) => (Object.keys(x).length ? x : kept(type.slug))); setForm(true); }}>
            {!at ? "Pick a time" : full ? `Join the waitlist for ${formatInTz(at, tz, "h:mm a")}` : `Continue with ${formatInTz(at, tz, "h:mm a")}`}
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
        <Input id="bk-name" name="name" autoComplete="name" defaultValue={typed.name ?? known?.name ?? ""} maxLength={80} autoFocus />
      </Field>
      <Field label="Business name" htmlFor="bk-company">
        <Input id="bk-company" name="company" autoComplete="organization" defaultValue={typed.company ?? known?.company ?? ""} maxLength={120} />
      </Field>
      <Field label="Email" htmlFor="bk-email" required error={errs.email}>
        <EmailInput id="bk-email" name="email" autoComplete="email" defaultValue={typed.email ?? known?.email ?? ""} maxLength={200} />
      </Field>
      <Field label="Phone" htmlFor="bk-phone" required={type.how === "phone"} error={errs.phone} hint={type.how === "phone" ? "The number we'll call." : undefined}>
        <Input id="bk-phone" name="phone" type="tel" autoComplete="tel" defaultValue={typed.phone ?? (known?.phone ? formatPhone(known.phone) : "")} maxLength={30} />
      </Field>
      {type.questions.map((q) => (
        <Field key={q.id} label={q.label} htmlFor={`bk-${q.id}`} required={q.required} error={errs[`q_${q.id}`]}>
          <Textarea id={`bk-${q.id}`} name={`q_${q.id}`} rows={2} maxLength={2000} defaultValue={typed[`q_${q.id}`] ?? ""} />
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
      {price && (
        <div className="space-y-3 border-t border-border pt-5">
          <dl className="space-y-1.5 text-[15px]">
            {price.taxCents > 0 && (
              <>
                <div className="flex justify-between gap-4 text-muted-foreground"><dt>{type.name}</dt><dd className="tabular-nums">{money(price.itemsCents)}</dd></div>
                <div className="flex justify-between gap-4 text-muted-foreground"><dt>Tax</dt><dd className="tabular-nums">{money(price.taxCents)}</dd></div>
              </>
            )}
            <div className="flex justify-between gap-4 text-[17px] font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(price.totalCents)}</dd></div>
          </dl>
          {price.terms && (
            <div className="text-[14px]">
              <h2 className="font-medium">If you cancel</h2>
              <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">{price.terms}</p>
            </div>
          )}
        </div>
      )}
      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
        {price ? `Pay ${money(price.totalCents)}` : "Book it"}
      </Button>
      <p className="text-[13px] text-muted-foreground">{price ? `You type your card in on Stripe's page, and ${orgName} never sees the number. We hold your time for half an hour while you pay.` : `${orgName} gets these details and may reply about your meeting.`}</p>
    </form>
  );
}

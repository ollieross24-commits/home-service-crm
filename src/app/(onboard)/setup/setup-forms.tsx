"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, CalendarDays, Car, Check, FileText, Lightbulb, MapPin, SprayCan, Store, Trash2, User, Users, UsersRound, Wallet } from "lucide-react";
import { ActionForm, FormError, SubmitButton, useFormState } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { AddressFields } from "@/components/address-fields";
import { Button } from "@/components/ui/button";
import { SquallMark } from "@/components/brand/squall-mark";
import { TIMEZONE_OPTIONS } from "@/lib/timezones";
import { COUNTRIES, addressErrors, isCountry } from "@/lib/regions";
import { COMMON_SERVICES, GOALS, TEAM_SIZES, TRADE_QUESTIONS, TRADE_SERVICES, firstWeekSteps, type Goal, type TeamSize } from "@/lib/onboarding";
import { INDUSTRIES, SERVICE_TRADES, isServiceBusiness, type Industry, type ServiceTrade } from "@/lib/industries";
import { cn } from "@/lib/utils";
import { finishSignupAction } from "./actions";

type Step = "kind" | "services" | "details" | "team" | "goal" | "name" | "address" | "plan" | "account";

const TRADE_ICON: Record<Industry, typeof Wallet> = { exterior_cleaning: SprayCan, holiday_lighting: Lightbulb, bin_cleaning: Trash2, car_detailing: Car, vending: Store };
const isTrade = (k: string): k is ServiceTrade => (SERVICE_TRADES as readonly string[]).includes(k);

const GOAL_ICON: Record<Goal, typeof Wallet> = { paid: Wallet, schedule: CalendarDays, quotes: FileText, doors: MapPin };
const TEAM_ICON: Record<TeamSize, typeof User> = { solo: User, small: Users, medium: UsersRound, large: Building2 };
/** Which screen to send them back to when the server finds a problem with a field. */
const FIELD_STEP: Record<string, Step> = {
  name: "name", phone: "name",
  country: "address", province: "address", addressLine1: "address", city: "address", postalCode: "address",
  ownerName: "account", ownerEmail: "account", password: "account",
};

/**
 * Sign-up, one question per screen. The business comes first and the login last, so nobody fills in a password
 * before they've seen what they're getting.
 */
export function SetupForms({ signedIn, defaultEmail }: { signedIn: boolean; defaultEmail?: string }) {
  return (
    <ActionForm action={finishSignupAction} successToast={false}>
      <Flow signedIn={signedIn} defaultEmail={defaultEmail} />
    </ActionForm>
  );
}

function Flow({ signedIn, defaultEmail }: { signedIn: boolean; defaultEmail?: string }) {
  const [trades, setTrades] = useState<Industry[]>([]);
  const [services, setServices] = useState<string[]>([]);
  const [answers, setAnswers] = useState<{ lightingMode?: string; detailingMode?: string }>({});
  const [team, setTeam] = useState<TeamSize | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [name, setName] = useState("");
  const [region, setRegion] = useState<{ country: string; code: string }>({ country: "CA", code: "PE" });
  const [tz, setTz] = useState("America/Halifax");
  const [tzOpen, setTzOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  const root = useRef<HTMLDivElement>(null);

  const service = trades.length > 0 && isServiceBusiness(trades);
  const serviceTrades = trades.filter(isTrade);
  const asks = serviceTrades.some((t) => t in TRADE_QUESTIONS);
  const steps: Step[] = [
    "kind",
    ...(service ? (["services"] as const) : []),
    ...(asks ? (["details"] as const) : []),
    "team",
    ...(service ? (["goal"] as const) : []),
    "name",
    "address",
    "plan",
    ...(signedIn ? [] : (["account"] as const)),
  ];
  /** Ticking a trade ticks its common services; unticking it drops all of its services. */
  const toggleTrade = (k: Industry) => {
    const on = trades.includes(k);
    setTrades((cur) => (on ? cur.filter((x) => x !== k) : INDUSTRIES.map((i) => i.key).filter((x) => x === k || cur.includes(x))));
    if (isTrade(k)) {
      const mine = TRADE_SERVICES[k] as readonly string[];
      setServices((cur) => (on ? cur.filter((x) => !mine.includes(x)) : [...cur, ...COMMON_SERVICES[k].filter((x) => !cur.includes(x))]));
    }
  };
  const [step, setStep] = useState<Step>("kind");
  const at = steps.indexOf(step);
  const last = at === steps.length - 1;

  const go = (to: Step, d: 1 | -1) => {
    setDir(d);
    setProblem(null);
    setStep(to);
  };
  const next = () => {
    const err = check(step);
    if (err) {
      setProblem(err);
      return;
    }
    if (!last) go(steps[at + 1], 1);
  };
  const back = () => at > 0 && go(steps[at - 1], -1);
  /** Single-choice screens move on by themselves, after the tap has had a moment to show. */
  const pickThenNext = (fn: () => void, from: Step) => {
    fn();
    const to = steps[steps.indexOf(from) + 1];
    setDir(1);
    setProblem(null);
    setTimeout(() => setStep((cur) => (cur === from && to ? to : cur)), 220);
  };

  function check(s: Step): string | null {
    if (s === "kind" && trades.length === 0) return "Pick at least one. You can add more later.";
    if (s === "services" && services.length === 0) return "Pick at least one. You can add more later.";
    if (s === "name" && name.trim().length < 2) return "Enter your business name.";
    if (s === "address") {
      const form = root.current?.closest("form");
      if (!form) return null;
      const fd = new FormData(form);
      const v = (k: string) => String(fd.get(k) ?? "").trim();
      const errs = addressErrors({ country: v("country"), region: v("province"), line1: v("addressLine1"), city: v("city"), postalCode: v("postalCode") });
      const first = Object.keys(errs)[0];
      if (first) {
        form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
        return errs[first];
      }
    }
    return null;
  }

  // The server found a problem: go back to the screen with that field (adjusting state during render, once per reply).
  const { state } = useFormState();
  const [handledAt, setHandledAt] = useState(0);
  if (state.ok === false && state.at && state.at !== handledAt) {
    setHandledAt(state.at);
    const keys = Object.keys(state.fieldErrors ?? {});
    const target = steps.find((s) => keys.some((k) => FIELD_STEP[k] === s));
    if (target && target !== step) go(target, -1);
  }

  // Each screen puts the cursor where the typing starts.
  useEffect(() => {
    // Never pull the cursor away from a box someone has already tapped into.
    const t = setTimeout(() => {
      const screenEl = root.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);
      if (!screenEl || screenEl.contains(document.activeElement)) return;
      screenEl.querySelector<HTMLElement>("input:not([type=hidden]):not([type=radio]):not([type=checkbox])")?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [step]);

  const regionName = (COUNTRIES[isCountry(region.country) ? region.country : "CA"].regions.find((r) => r[0] === region.code)?.[1]) ?? "your area";
  const firstStep = firstWeekSteps(goal ?? undefined, team ?? undefined, { pricedServices: 0, customers: 0, quotesSent: 0, jobs: 0, invoices: 0, cardPayments: false, teammates: 0, doors: 0 }, trades)[0];
  const pct = Math.round(((at + (last ? 1 : 0)) / steps.length) * 100);
  const tzLabel = TIMEZONE_OPTIONS.find(([v]) => v === tz)?.[1] ?? tz;

  const screen = (s: Step, title: string, sub: ReactNode, body: ReactNode) => (
    <section data-step={s} hidden={step !== s} aria-labelledby={`q-${s}`} className={cn(step === s && (dir === 1 ? "ob-in-fwd" : "ob-in-back"))}>
      <h1 id={`q-${s}`} className="text-[26px] font-semibold leading-tight tracking-tight text-balance">
        {title}
      </h1>
      {sub && <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{sub}</p>}
      <div className="mt-7">{body}</div>
    </section>
  );

  return (
    <div
      ref={root}
      className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col px-4 sm:px-6"
      onKeyDown={(e) => {
        // Enter moves on; only the last screen sends the form.
        if (e.key === "Enter" && !last && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault();
          next();
        }
      }}
    >
      <header className="sticky top-0 z-10 -mx-4 flex items-center gap-3 bg-background/95 px-4 pb-3 pt-[max(env(safe-area-inset-top),14px)] backdrop-blur sm:-mx-6 sm:px-6">
        {at > 0 ? (
          <button type="button" onClick={back} className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-foreground" aria-label="Back">
            <ArrowLeft className="size-5" aria-hidden />
          </button>
        ) : (
          <span className="grid size-10 shrink-0 place-items-center">
            <SquallMark size={28} />
          </span>
        )}
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Sign-up progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="ob-bar h-full rounded-full bg-primary" style={{ width: `${Math.max(pct, 6)}%` }} />
        </div>
        {(step === "team" || step === "goal") && (
          // These two only tune the setup; nobody has to answer them.
          <button type="button" onClick={() => go(steps[at + 1], 1)} className="shrink-0 rounded-md px-2 py-1.5 text-[14px] font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground">
            Skip
          </button>
        )}
      </header>

      <main className="flex-1 pb-8 pt-6">
        {screen(
          "kind",
          "What kind of business do you run?",
          <>
            Pick everything you do: it all runs under one business name. A few quick questions, about a minute. Joining someone else&apos;s team? Open the invite link they sent you instead.
          </>,
          <div className="space-y-3" role="group" aria-labelledby="q-kind">
            {INDUSTRIES.map((i) => (
              <Choice key={i.key} type="checkbox" name="industries[]" value={i.key} checked={trades.includes(i.key)} onChange={() => toggleTrade(i.key)} icon={TRADE_ICON[i.key]} title={i.label} note={i.description} />
            ))}
            <p className="pt-3 text-center text-[13.5px] text-muted-foreground">
              Already have an account?{" "}
              <Link href="/login" className="font-medium text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </div>,
        )}

        {service &&
          screen(
            "services",
            "What do you offer?",
            "Pick all that apply. They go straight into your price book.",
            <div className="space-y-5">
              {serviceTrades.map((t) => (
                <fieldset key={t}>
                  {serviceTrades.length > 1 && <legend className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{INDUSTRIES.find((i) => i.key === t)?.label}</legend>}
                  <div className="flex flex-wrap gap-2.5">
                    {TRADE_SERVICES[t].map((s) => {
                      const on = services.includes(s);
                      return (
                        <label key={s} className={cn("ob-press relative inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full border-2 px-4 text-[15px] font-medium transition-colors", on ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface hover:border-border-strong", "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40")}>
                          <input type="checkbox" name="services[]" value={s} checked={on} onChange={() => setServices((cur) => (on ? cur.filter((x) => x !== s) : [...cur, s]))} className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0" />
                          <span className={cn("grid size-5 place-items-center rounded-full transition-colors", on ? "bg-primary text-primary-foreground" : "border border-border-strong")} aria-hidden>
                            {on && <Check className="size-3.5" strokeWidth={3} />}
                          </span>
                          {s}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>,
          )}

        {asks &&
          screen(
            "details",
            "A little about how you work",
            "This shapes your first week. You can change it later in Settings.",
            <div className="space-y-6">
              {serviceTrades.includes("holiday_lighting") && <Pick name="lightingMode" q={TRADE_QUESTIONS.holiday_lighting} value={answers.lightingMode} onChange={(v) => setAnswers((a) => ({ ...a, lightingMode: v }))} />}
              {serviceTrades.includes("bin_cleaning") && (
                <TextField name="binArea" label={TRADE_QUESTIONS.bin_cleaning.label} hint={TRADE_QUESTIONS.bin_cleaning.hint} placeholder="e.g. Charlottetown" className="[&_input]:h-12 [&_input]:text-[16px]" />
              )}
              {serviceTrades.includes("car_detailing") && <Pick name="detailingMode" q={TRADE_QUESTIONS.car_detailing} value={answers.detailingMode} onChange={(v) => setAnswers((a) => ({ ...a, detailingMode: v }))} />}
            </div>,
          )}

        {screen(
          "team",
          "How many people work in the business?",
          "Count yourself. Squall costs the same either way.",
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-labelledby="q-team">
            {TEAM_SIZES.map((t) => (
              <Choice key={t.key} type="radio" name="teamSize" value={t.key} checked={team === t.key} onChange={() => pickThenNext(() => setTeam(t.key), "team")} icon={TEAM_ICON[t.key]} title={t.label} stacked />
            ))}
          </div>,
        )}

        {service &&
          screen(
            "goal",
            "What should Squall sort out first?",
            "We'll put that at the top of your first week.",
            <div className="space-y-3" role="radiogroup" aria-labelledby="q-goal">
              {GOALS.map((g) => (
                <Choice key={g.key} type="radio" name="goal" value={g.key} checked={goal === g.key} onChange={() => pickThenNext(() => setGoal(g.key), "goal")} icon={GOAL_ICON[g.key]} title={g.label} note={g.description} />
              ))}
            </div>,
          )}

        {screen(
          "name",
          "What's your business called?",
          "It goes on your quotes, invoices and booking page.",
          <div className="space-y-4">
            <TextField name="name" label="Business name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="organization" placeholder="e.g. Harbourside Window Co." className="[&_input]:h-12 [&_input]:text-[16px]" />
            <TextField name="phone" label="Business phone (optional)" type="tel" autoComplete="tel" className="[&_input]:h-12 [&_input]:text-[16px]" />
          </div>,
        )}

        {screen(
          "address",
          "Where are you based?",
          "Sets your sales tax, holidays and time zone.",
          <div className="space-y-4">
            <AddressFields
              onRegion={(country, code, t) => {
                setRegion({ country, code });
                if (t) setTz(t);
              }}
            />
            <input type="hidden" name="timezone" value={tz} />
            {tzOpen ? (
              <SelectField name="_tz" label="Time zone" value={tz} onChange={(e) => setTz(e.target.value)}>
                {TIMEZONE_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </SelectField>
            ) : (
              <p className="text-[13.5px] text-muted-foreground">
                Time zone: {tzLabel}.{" "}
                <button type="button" onClick={() => setTzOpen(true)} className="font-medium text-primary hover:underline">
                  Change
                </button>
              </p>
            )}
          </div>,
        )}

        {screen(
          "plan",
          name.trim() ? `${name.trim()} is ready to go` : "Your business is ready to go",
          signedIn ? "Here's what's set up for you." : "Here's what's set up. Save it with an account on the next screen.",
          <ul className="divide-y divide-border border-y border-border">
            {[
              ...(service ? [`${services.length} service${services.length === 1 ? "" : "s"} in your price book: ${services.slice(0, 3).join(", ")}${services.length > 3 ? "…" : ""}`] : []),
              ...(serviceTrades.includes("holiday_lighting") ? ["Roofline measuring on the satellite map and light mockups"] : []),
              ...(serviceTrades.includes("bin_cleaning") ? ["Garbage pickup schedule and bin routes"] : []),
              ...(serviceTrades.includes("car_detailing") ? ["Vehicles on every customer and prices by vehicle size"] : []),
              ...(trades.includes("vending") ? ["Machine sales and service calls in your price book", "Restock board and route planning"] : []),
              `Sales tax for ${regionName}`,
              ...(service ? ["Statutory holidays marked as closed days", `Your first week, starting with “${firstStep.title.toLowerCase()}”`] : ["Lead stages for finding new locations"]),
            ].map((line, i) => (
              <li key={line} className={cn("flex items-start gap-3 py-3.5 text-[15.5px]", step === "plan" && "ob-tick")} style={{ animationDelay: `${150 + i * 140}ms` }}>
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-success text-white" aria-hidden>
                  <Check className="size-4" strokeWidth={3} />
                </span>
                <span className="pt-0.5">{line}</span>
              </li>
            ))}
          </ul>,
        )}

        {!signedIn &&
          screen(
            "account",
            "Save your setup",
            "Create your login. Your free trial starts today.",
            <div className="space-y-4 [&_input]:h-12 [&_input]:text-[16px]">
              <TextField name="ownerName" label="Your name" autoComplete="name" />
              <TextField name="ownerEmail" label="Email" type="email" autoComplete="email" defaultValue={defaultEmail} />
              <TextField name="password" label="Password" type="password" autoComplete="new-password" hint="At least 10 characters." />
            </div>,
          )}
        {signedIn && <input type="hidden" name="email" value={defaultEmail ?? ""} />}
      </main>

      <footer className="sticky bottom-0 -mx-4 border-t border-border bg-background/95 px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3 backdrop-blur sm:-mx-6 sm:border-0 sm:px-6">
        {problem && (
          <p role="alert" className="mb-3 text-[14px] font-medium text-danger">
            {problem}
          </p>
        )}
        {last && <FormError />}
        {last ? (
          <SubmitButton size="lg" className="ob-press h-12 w-full text-[16px]">
            {signedIn ? "Open Squall" : "Create account"}
          </SubmitButton>
        ) : step === "kind" || step === "team" || step === "goal" ? (
          // Tapping an answer moves on; the button is there for keyboards and second thoughts.
          <Button type="button" size="lg" className="ob-press h-12 w-full text-[16px]" onClick={next} disabled={(step === "team" && !team) || (step === "goal" && !goal)}>
            Continue
          </Button>
        ) : (
          <Button type="button" size="lg" className="ob-press h-12 w-full text-[16px]" onClick={next}>
            {step === "plan" ? "Save my setup" : "Continue"}
          </Button>
        )}
      </footer>
    </div>
  );
}

/** One of a trade's sign-up questions with a few fixed answers. */
function Pick({ name, q, value, onChange }: { name: string; q: { label: string; options: readonly (readonly [string, string])[] }; value?: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-2.5 text-[15px] font-semibold">{q.label}</legend>
      <div className="flex flex-wrap gap-2.5">
        {q.options.map(([v, l]) => (
          <label key={v} className={cn("ob-press relative inline-flex min-h-12 cursor-pointer items-center rounded-full border-2 px-4 text-[15px] font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40", value === v ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border bg-surface hover:border-border-strong")}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0" />
            {l}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Choice({ type, name, value, checked, onChange, icon: Icon, title, note, stacked }: { type: "radio" | "checkbox"; name: string; value: string; checked: boolean; onChange: () => void; icon: typeof User; title: string; note?: string; stacked?: boolean }) {
  return (
    <label
      className={cn(
        "ob-press relative flex cursor-pointer gap-3.5 rounded-2xl border-2 bg-surface p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40",
        stacked ? "min-h-28 flex-col justify-between" : "items-center",
        checked ? "border-primary bg-primary-soft/60" : "border-border hover:border-border-strong",
      )}
    >
      <input type={type} name={name} value={value} checked={checked} onChange={onChange} className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0" />
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl transition-colors", checked ? "bg-primary text-primary-foreground" : "bg-surface-2 text-muted-foreground")} aria-hidden>
        <Icon className="size-5.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold">{title}</span>
        {note && <span className="mt-0.5 block text-[13.5px] leading-snug text-muted-foreground">{note}</span>}
      </span>
    </label>
  );
}

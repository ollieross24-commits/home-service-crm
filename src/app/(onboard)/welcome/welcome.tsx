"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { choosePlanAction } from "@/app/(app)/settings/plan/actions";
import { ArrowLeft, Check, FileText, MapPinned, Package, Repeat, Route, Store, TrendingUp, Users, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SquallMark } from "@/components/brand/squall-mark";
import { cn } from "@/lib/utils";

type Slide = { icon: LucideIcon; title: string; body: string; points: string[]; where: string };

const SERVICE_TOUR: Slide[] = [
  {
    icon: Users,
    title: "Customers and jobs",
    body: "Every customer, address and job lives in one place.",
    points: ["Add a customer with their address, and it pins on the map", "Book a job on the schedule and assign it to someone", "Your crew sees their day on their phone, with directions"],
    where: "Customers and Schedule",
  },
  {
    icon: FileText,
    title: "Quotes that turn into work",
    body: "Send a quote in a minute and let the customer say yes online.",
    points: ["Pick services from your price list", "The customer approves and signs from a link", "An approved quote becomes a job in one tap"],
    where: "Sales → Estimates",
  },
  {
    icon: Wallet,
    title: "Get paid",
    body: "Invoice when the job is done and see who still owes you.",
    points: ["Turn a finished job into an invoice", "Customers pay by card once you connect Stripe", "Record cash, e-Transfer and cheques too"],
    where: "Money → Invoices",
  },
  {
    icon: Repeat,
    title: "Service plans",
    body: "Recurring customers bring steady money every month.",
    points: ["Sell a plan with visits through the year", "The customer signs online", "Squall books each visit for you"],
    where: "Sales → Service plans",
  },
  {
    icon: TrendingUp,
    title: "Grow the business",
    body: "Find new work and see what it adds up to.",
    points: ["Knock doors with the map and track every house", "Put a quote form on your website", "Set an income goal and see the jobs it takes"],
    where: "Growth and the dashboard",
  },
];

const VENDING_TOUR: Slide[] = [
  {
    icon: Store,
    title: "Locations and machines",
    body: "Each location, its machines and what's in them.",
    points: ["Add a location and its machines", "Set what each slot holds and its price", "See sales and margin for every machine"],
    where: "Vending → Locations",
  },
  {
    icon: Package,
    title: "Restock board",
    body: "Know what to bring before you leave.",
    points: ["See which machines are running low", "Build a pick list for the day", "Record what you filled at each stop"],
    where: "Vending → Restock",
  },
  {
    icon: Route,
    title: "Routes",
    body: "Visit machines in the best order.",
    points: ["Plan a route across your locations", "Follow it stop by stop on your phone", "Track the cash you collect"],
    where: "Vending → Routes",
  },
];

export function Welcome({
  firstName,
  businessName,
  service,
  next,
  trialDaysLeft,
  plans,
  picked,
  plansOnly = false,
}: {
  firstName: string;
  businessName: string;
  service: boolean;
  next: string;
  trialDaysLeft: number | null;
  plans: { key: string; name: string; people: string; price: string; suggested: boolean; fits: boolean }[];
  /** The plan selected to start with: the one already picked, else the one that fits the team. */
  picked: string;
  /** Straight to the plans, after the guided setup in the app. */
  plansOnly?: boolean;
}) {
  const tour = service ? SERVICE_TOUR : VENDING_TOUR;
  // Step 0 is the hello, then the tour, then the plans.
  const total = tour.length + 2;
  const [at, setAt] = useState(plansOnly ? total - 1 : 0);
  const [dir, setDir] = useState<1 | -1>(1);
  const go = (to: number) => {
    setDir(to > at ? 1 : -1);
    setAt(Math.max(0, Math.min(total - 1, to)));
  };
  const lastStep = at === total - 1;
  const slide = at > 0 && !lastStep ? tour[at - 1] : null;
  const trial = trialDaysLeft !== null;
  const router = useRouter();
  const [plan, setPlan] = useState(picked);
  const [saving, startSaving] = useTransition();
  const chosen = plans.find((p) => p.key === plan);
  // Saves the plan they tapped, then goes on. The trial stays free whichever plan they pick.
  const start = () =>
    startSaving(async () => {
      if (plans.length > 1) {
        const r = await choosePlanAction(plan);
        if (!r.ok) {
          toast.error(r.message ?? "Couldn't save your plan");
          return;
        }
      }
      router.push(next);
    });

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 sm:px-6">
      <header className="flex h-16 items-center gap-3">
        {plansOnly ? (
          <SquallMark size={28} className="text-primary" />
        ) : at > 0 ? (
          <button type="button" onClick={() => go(at - 1)} className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-foreground" aria-label="Back">
            <ArrowLeft className="size-5" />
          </button>
        ) : (
          <SquallMark size={28} className="text-primary" />
        )}
        <div className={cn("flex flex-1 justify-center gap-1.5", plansOnly && "invisible")} aria-hidden>
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={cn("h-1.5 rounded-full transition-all duration-300", i === at ? "w-6 bg-primary" : i < at ? "w-1.5 bg-primary/50" : "w-1.5 bg-border-strong")} />
          ))}
        </div>
        {!lastStep ? (
          <button type="button" onClick={() => go(total - 1)} className="rounded-md px-2 py-1.5 text-[14px] font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground">
            Skip tour
          </button>
        ) : (
          <span className="w-10" />
        )}
      </header>

      <main key={at} className={cn("flex flex-1 flex-col justify-center py-6", dir === 1 ? "ob-in-fwd" : "ob-in-back")} aria-live="polite">
        {at === 0 && (
          <div className="space-y-4">
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight">Welcome{firstName ? `, ${firstName}` : ""}.</h1>
            <p className="text-[16.5px] text-muted-foreground">
              {businessName} is set up. Here&apos;s a quick look at how Squall works. It takes about a minute.
            </p>
            {trial && (
              <p className="rounded-lg bg-primary-soft px-4 py-3 text-[14.5px] text-primary-soft-foreground">
                Your {trialDaysLeft}-day free trial has started. No card needed until you pick a plan.
              </p>
            )}
          </div>
        )}

        {slide && (
          <div className="space-y-5">
            <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground">
              <slide.icon className="size-7" aria-hidden />
            </span>
            <div className="space-y-2">
              <p className="text-[13px] font-medium text-muted-foreground">
                {at} of {tour.length}
              </p>
              <h1 className="text-[26px] font-semibold leading-tight tracking-tight">{slide.title}</h1>
              <p className="text-[16px] text-muted-foreground">{slide.body}</p>
            </div>
            <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
              {slide.points.map((p, i) => (
                <li key={p} className="ob-tick flex items-start gap-3 px-4 py-3.5 text-[15px]" style={{ animationDelay: `${120 + i * 120}ms` }}>
                  <Check className="mt-0.5 size-[18px] shrink-0 text-primary" aria-hidden />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            <p className="flex items-center gap-2 text-[13.5px] text-muted-foreground">
              <MapPinned className="size-4" aria-hidden /> Find it in {slide.where}
            </p>
          </div>
        )}

        {lastStep && (
          <div className="space-y-5">
            <div className="space-y-2">
              <h1 className="text-[26px] font-semibold leading-tight tracking-tight">{trial ? "Pick your plan" : "You're all set"}</h1>
              <p className="text-[16px] text-muted-foreground">
                {trial
                  ? `Tap the plan you want. Everything is free for ${trialDaysLeft} more day${trialDaysLeft === 1 ? "" : "s"}, with no card needed. After the trial, it's a monthly subscription.`
                  : "This business isn't charged. Jump in whenever you're ready."}
              </p>
            </div>
            {trial && (
              <div role="radiogroup" aria-label="Plan" className="space-y-2.5">
                {plans.map((p) => {
                  const on = p.key === plan;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={!p.fits}
                      onClick={() => setPlan(p.key)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl border bg-surface px-4 py-3.5 text-left transition-colors",
                        on ? "border-primary ring-1 ring-primary" : "border-border hover:border-border-strong",
                        !p.fits && "cursor-not-allowed opacity-50",
                      )}
                    >
                      <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border-2", on ? "border-primary bg-primary" : "border-border-strong")} aria-hidden>
                        {on && <Check className="size-3 text-primary-foreground" strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 font-medium">
                          {p.name}
                          {p.suggested && <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[12px] font-medium text-primary-soft-foreground">Fits your team</span>}
                        </span>
                        <span className="block text-[13.5px] text-muted-foreground">{p.fits ? p.people : `${p.people}. Your team is too big for this plan.`}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="text-[18px] font-semibold tabular-nums">{p.price}</span>
                        <span className="text-[13px] text-muted-foreground"> /month</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {trial && <p className="text-[13px] text-muted-foreground">Plus tax. You won&apos;t be charged during the trial. Change plans or cancel any time in Settings → Plan. If your team outgrows a plan, it moves up to the next one.</p>}
          </div>
        )}
      </main>

      <footer className="sticky bottom-0 -mx-4 space-y-2 bg-background/95 px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3 backdrop-blur sm:-mx-6 sm:px-6">
        {lastStep ? (
          <>
            {trial ? (
              <Button type="button" size="lg" loading={saving} className="ob-press h-12 w-full text-[16px]" onClick={start}>
                {plans.length > 1 && chosen ? `Start my free trial on ${chosen.name}` : "Start my free trial"}
              </Button>
            ) : (
              <Button asChild size="lg" className="ob-press h-12 w-full text-[16px]">
                <Link href={next}>Open Squall</Link>
              </Button>
            )}
          </>
        ) : (
          <Button type="button" size="lg" className="ob-press h-12 w-full text-[16px]" onClick={() => go(at + 1)}>
            {at === 0 ? "Show me around" : at === tour.length ? "See plans" : "Next"}
          </Button>
        )}
      </footer>
    </div>
  );
}

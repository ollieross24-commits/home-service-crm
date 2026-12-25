"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** One stop on the guided setup: a page, the thing on it to point at, and what to do there. */
type Stop = { path: string; target?: string; title: string; body: string };

const KEY = "squall-setup-guide";

function stopsFor(industries: readonly string[]): Stop[] {
  if (industries.length > 0 && industries.every((i) => i === "agency")) return [];
  const vendingOnly = industries.length > 0 && industries.every((i) => i === "vending");
  if (vendingOnly)
    return [
      { path: "/vending", target: "page-header", title: "Your vending home", body: "Sales, stock and what needs refilling across every machine. Start here each day." },
      { path: "/vending/locations", target: "page-actions", title: "Add a location", body: "Each spot where you have machines, who hosts it and the cut they get. Add your first one here." },
      { path: "/vending/routes", target: "page-header", title: "Plan your routes", body: "Group locations into a route and follow it stop by stop on your phone." },
      { path: "/settings/billing", target: "stripe", title: "Get paid by card", body: "Connect your own Stripe account. The money goes straight to you." },
    ];
  const trade: Stop[] = [];
  if (industries.includes("holiday_lighting")) trade.push({ path: "/lighting/settings", target: "page-header", title: "Lighting prices", body: "Set a price per foot. When you trace a roofline on the map, the quote prices itself." });
  if (industries.includes("bin_cleaning")) trade.push({ path: "/bins/schedule", target: "page-header", title: "Pickup schedule", body: "Import your area's garbage days so cleans land the same day as pickup." });
  if (industries.includes("snow_clearing")) trade.push({ path: "/snow", target: "page-header", title: "Snow board", body: "Add your walkway clients, then start a storm run: one job per property, in the shortest route." });
  if (industries.includes("car_detailing")) trade.push({ path: "/detailing/pricing", target: "page-header", title: "Vehicle prices", body: "Set a price for each vehicle size. Quotes fill in from these." });
  return [
    { path: "/dashboard", target: "first-week", title: "Your setup checklist", body: "These few steps get you ready to work. We'll walk through them now, and the list stays here until it's done." },
    { path: "/settings/pricebook", target: "pricebook", title: "Set your prices", body: "Add what you sell and what you charge. Quotes and invoices fill in from this list, so you never type a price twice." },
    ...trade,
    { path: "/customers", target: "page-actions", title: "Add your customers", body: "Add someone you're working for this week. Their address pins on the map and their history lives here." },
    { path: "/estimates", target: "page-actions", title: "Send a quote", body: "Pick services from your price book. The customer approves it from their phone, and it becomes a job." },
    { path: "/calendar", target: "page-header", title: "Your schedule", body: "Booked jobs land here. Drag to move them; your crew sees their own day on their phone." },
    { path: "/invoices", target: "page-actions", title: "Get paid", body: "Turn a finished job into an invoice. Customers pay from the email, and you see it the moment they do." },
    { path: "/settings/billing", target: "stripe", title: "Take card payments", body: "Connect your own Stripe account so invoices get a Pay button. The money goes straight to you." },
    { path: "/team", target: "page-actions", title: "Invite your crew", body: "Add the people who work with you. They see their jobs and clock in from their phones." },
  ];
}

/**
 * The guided setup new owners get right after sign-up: it goes page by page, points at the thing to set up, and ends
 * on the plans and the free trial. Started with ?guide=1; the step is kept in this browser so it survives page loads.
 */
export function SetupGuide({ industries }: { industries: readonly string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stops = useMemo(() => stopsFor(industries), [industries]);
  const [at, setAt] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);

  // Start from ?guide=1, or pick up where this browser left off.
  useEffect(() => {
    let start: number | null = null;
    try {
      if (params.get("guide") === "1") {
        localStorage.setItem(KEY, "0");
        start = 0;
      } else {
        const saved = localStorage.getItem(KEY);
        start = saved === null ? null : Number(saved);
      }
    } catch {
      start = params.get("guide") === "1" ? 0 : null;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage once on load
    setAt(start !== null && start >= 0 && start < stops.length ? start : null);
  }, [params, stops.length]);

  const stop = at === null ? null : stops[at];

  const finish = useCallback(
    (toPlans: boolean) => {
      try {
        localStorage.removeItem(KEY);
      } catch {}
      setAt(null);
      if (toPlans) router.push("/welcome?plans=1");
    },
    [router],
  );
  const goTo = useCallback(
    (i: number) => {
      if (i >= stops.length) return finish(true);
      try {
        localStorage.setItem(KEY, String(i));
      } catch {}
      setAt(i);
      if (stops[i].path !== pathname) router.push(stops[i].path);
    },
    [finish, pathname, router, stops],
  );

  // Find the thing to point at once the page has drawn it, and keep the highlight on it as the page moves.
  useEffect(() => {
    if (!stop || stop.path !== pathname || !stop.target) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing to point at on this page
      setBox(null);
      return;
    }
    let el: Element | null = null;
    let tries = 0;
    const measure = () => setBox(el ? el.getBoundingClientRect() : null);
    const find = window.setInterval(() => {
      el = document.querySelector(`[data-tour="${stop.target}"]`);
      if (el || ++tries > 30) {
        window.clearInterval(find);
        if (el) {
          // Bring it near the top, so the guide card at the bottom doesn't cover it on a phone.
          (el as HTMLElement).style.scrollMarginTop = "24px";
          el.scrollIntoView({ block: "start", behavior: "smooth" });
          window.setTimeout(measure, 350);
        }
        measure();
      }
    }, 100);
    const scroller = document.querySelector("main");
    window.addEventListener("resize", measure);
    scroller?.addEventListener("scroll", measure, { passive: true });
    return () => {
      window.clearInterval(find);
      window.removeEventListener("resize", measure);
      scroller?.removeEventListener("scroll", measure);
    };
  }, [stop, pathname]);

  if (!stop || at === null) return null;
  const onPage = stop.path === pathname;
  const last = at === stops.length - 1;
  const pad = 8;

  return (
    <>
      {onPage && box ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[60] rounded-xl ring-2 ring-primary transition-[top,left,width,height] duration-300 motion-reduce:transition-none"
          style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.45)" }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-[60] bg-black/45" />
      )}
      <section
        role="dialog"
        aria-labelledby="guide-title"
        className="fixed inset-x-3 bottom-[max(env(safe-area-inset-bottom),12px)] z-[61] mx-auto max-w-md rounded-2xl border border-border bg-surface p-4 shadow-xl sm:bottom-6"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-small font-medium text-muted-foreground">
              Setup {at + 1} of {stops.length}
            </p>
            <h2 id="guide-title" className="mt-0.5 text-heading font-semibold tracking-tight">
              {stop.title}
            </h2>
          </div>
          <button type="button" onClick={() => finish(true)} aria-label="End the guide" className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
        <p className="mt-1.5 text-lead leading-relaxed text-muted-foreground">{stop.body}</p>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${((at + 1) / stops.length) * 100}%` }} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          {at > 0 && (
            <Button variant="ghost" onClick={() => goTo(at - 1)}>
              Back
            </Button>
          )}
          <span className="flex-1" />
          {!onPage && (
            <Button variant="secondary" onClick={() => router.push(stop.path)}>
              Take me there
            </Button>
          )}
          <Button onClick={() => goTo(at + 1)}>{last ? "See plans" : "Next"}</Button>
        </div>
      </section>
    </>
  );
}

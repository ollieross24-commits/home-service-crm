"use client";
import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  RotateCcw,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Play,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { JobStatusBadge } from "@/components/crm/status";
import { getLocation } from "@/lib/geolocation";
import { toE164 } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import { transitionAction } from "../jobs/actions";
import { TimeClock } from "@/components/crm/time-clock";
import { RoutePlanCard } from "./route-card";
import { OnMyWayText } from "./on-my-way";
import { WxChip, WxCredit } from "@/components/crm/weather";
import type { WxView } from "@/lib/weather";

type J = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  customerName: string;
  customerPhone: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  color: string | null;
};

type Pay = {
  byJob: Record<string, { cents: number; parts: string[] }>;
  todayCents: number;
  todayEarnedCents: number;
  weekCents: number;
  currency: string;
};
const toMoney = (c: number, currency: string) =>
  (c / 100).toLocaleString("en-CA", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  });

export function FieldDay({
  heading,
  date,
  tz,
  today,
  upcoming,
  clock,
  pay,
  onboardingTodo,
  showPerformance,
  week,
  finished,
  doors,
  weather,
  company,
  techName,
  quo,
}: {
  company: string;
  techName: string;
  quo: boolean;
  heading: string;
  date: string;
  tz: string;
  today: J[];
  upcoming: J[];
  clock: {
    entry: {
      clockInAt: string;
      breakMinutes: number;
      breakStartedAt: string | null;
    } | null;
  } | null;
  pay: Pay | null;
  onboardingTodo: number;
  showPerformance: boolean;
  week: Week | null;
  finished: Finished[];
  doors: { id: string; address: string | null; note: string | null; at: string; when: "late" | "today" | "later" }[];
  /** Forecasts by job id for the visits in the week ahead, and today's working hours in the area. */
  weather: { jobs: Record<string, WxView>; today: WxView | null } | null;
}) {
  const done = today.filter((j) => j.status === "completed").length;
  const dollars = (c: number) => toMoney(c, pay?.currency ?? "CAD");
  const next = today.length === 0 ? upcoming[0] : undefined;
  const later = next ? upcoming.slice(1) : upcoming;
  const wxFor = (id: string) => weather?.jobs[id];
  const showsWx = Boolean(weather && (weather.today || Object.keys(weather.jobs).length));
  return (
    <div className="mx-auto max-w-5xl">
      <div>
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          {date}
          {weather?.today && <WxChip view={weather.today} label small />}
        </p>
        <h1 className="text-[22px] font-semibold tracking-tight">{heading}</h1>
        <p className="text-[13.5px] text-muted-foreground">
          {today.length === 0
            ? "No jobs assigned to you today."
            : `${done} of ${today.length} jobs done today`}
        </p>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        {/* The page scrolls inside the app shell, below its header, so the sticky offset matches the page's top
            padding: higher, and the column would sit lower than the jobs beside it before anything scrolls. */}
        <aside
          className="space-y-4 lg:sticky lg:top-7 lg:order-2"
          aria-label="Your pay and time"
        >
          {week && (
            <WeekCard
              week={week}
              dollars={dollars}
              showLink={showPerformance}
            />
          )}
          {pay && (
            <section
              aria-label="Your pay"
              className="grid grid-cols-3 overflow-hidden rounded-xl border border-border bg-surface"
            >
              <PayTile
                label="Earned today"
                value={dollars(pay.todayEarnedCents)}
                strong
              />
              <PayTile
                label="If you finish today"
                value={dollars(pay.todayCents)}
                border
              />
              <PayTile
                label="This week"
                value={dollars(pay.weekCents)}
                border
              />
            </section>
          )}
          {!week && showPerformance && (
            <Link
              href="/field/performance"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
            >
              See my performance{" "}
              <ChevronRight className="size-3.5" aria-hidden />
            </Link>
          )}
          {clock && <TimeClock entry={clock.entry} />}
        </aside>

        <div className="min-w-0 space-y-5 lg:order-1">
          {onboardingTodo > 0 && (
            <Link
              href="/onboarding"
              className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary-soft px-4 py-3 hover:border-primary/60"
            >
              <ClipboardCheck
                className="size-5 shrink-0 text-primary"
                aria-hidden
              />
              <span className="flex-1 text-[14px]">
                <span className="font-medium">
                  {onboardingTodo === 1
                    ? "1 thing"
                    : `${onboardingTodo} things`}{" "}
                  to finish before you start
                </span>
                <span className="block text-[12.5px] text-muted-foreground">
                  Agreements to sign and training to watch.
                </span>
              </span>
              <ChevronRight
                className="size-4 text-muted-foreground"
                aria-hidden
              />
            </Link>
          )}

          <RoutePlanCard jobs={today} />

          {today.length > 0 ? (
            <section aria-label="Today's jobs">
              <h2 className="mb-2 text-[14px] font-semibold">Today</h2>
              <ol className="space-y-3">
                {today.map((j) => (
                  <FieldJob
                    key={j.id}
                    job={j}
                    weather={wxFor(j.id)}
                    tz={tz}
                    pay={pay?.byJob[j.id]}
                    currency={pay?.currency ?? "CAD"}
                    company={company}
                    techName={techName}
                    quo={quo}
                  />
                ))}
              </ol>
            </section>
          ) : next ? (
            <section aria-label="Next job">
              <h2 className="mb-2 text-[14px] font-semibold">Next up</h2>
              <Link
                href={`/jobs/${next.id}`}
                className="block overflow-hidden rounded-xl border border-border bg-surface hover:border-border-strong"
                style={{
                  borderLeft: `4px solid ${next.color ?? "var(--primary)"}`,
                }}
              >
                <div className="flex items-start gap-4 p-4">
                  <div className="w-20 shrink-0">
                    <p className="text-[15px] font-semibold">
                      {fmtTz(next.startsAt, tz, "EEE, MMM d")}
                    </p>
                    <p className="text-[13px] text-muted-foreground">
                      {fmtTz(next.startsAt, tz, "h:mm a")}
                    </p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold">
                      {next.customerName}
                    </p>
                    {(next.title || wxFor(next.id)) && (
                      <p className="flex min-w-0 items-center gap-2 text-[13px]">
                        {next.title && <span className="truncate">{next.title}</span>}
                        {wxFor(next.id) && <WxChip view={wxFor(next.id)!} small />}
                      </p>
                    )}
                    {next.address && (
                      <p className="mt-0.5 flex items-center gap-1 truncate text-[12.5px] text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" aria-hidden />{" "}
                        {next.address}
                      </p>
                    )}
                  </div>
                  {pay?.byJob[next.id] && (
                    <span className="earn-chip shrink-0">
                      {dollars(pay.byJob[next.id].cents)}
                    </span>
                  )}
                </div>
              </Link>
              <p className="mt-2 text-[12.5px] text-muted-foreground">
                Nothing on today. Enjoy the day off.
              </p>
            </section>
          ) : (
            <section className="flex items-start gap-3 rounded-xl border border-dashed border-border-strong bg-surface p-4">
              <CalendarDays
                className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <div>
                <p className="text-[14px] font-medium">
                  Nothing booked for you yet
                </p>
                <p className="text-[12.5px] text-muted-foreground">
                  When the office gives you a job, you&apos;ll see the address,
                  the customer&apos;s number and what you&apos;ll earn on it
                  here.
                </p>
              </div>
            </section>
          )}

          {later.length > 0 && (
            <section aria-label="Coming up">
              <h2 className="mb-2 text-[14px] font-semibold">Coming up</h2>
              <Card>
                <ul className="divide-y divide-border">
                  {later.map((j) => (
                    <li key={j.id}>
                      <Link
                        href={`/jobs/${j.id}`}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2"
                      >
                        <div className="w-16 shrink-0 text-[12.5px] text-muted-foreground">
                          <p className="font-medium text-foreground">
                            {fmtTz(j.startsAt, tz, "EEE d")}
                          </p>
                          {fmtTz(j.startsAt, tz, "h:mm a")}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-medium">
                            {j.customerName}
                          </p>
                          <p className="truncate text-[12.5px] text-muted-foreground">
                            {j.address}
                          </p>
                        </div>
                        {wxFor(j.id) && <WxChip view={wxFor(j.id)!} small />}
                        {pay?.byJob[j.id] && (
                          <span className="earn-chip">
                            {dollars(pay.byJob[j.id].cents)}
                          </span>
                        )}
                        <ChevronRight className="size-4 text-subtle-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}

          {showsWx && <WxCredit className="block text-right" />}

          {doors.length > 0 && (
            <section aria-label="Doors to go back to">
              <h2 className="mb-2 flex items-center justify-between text-[14px] font-semibold">
                Doors to go back to
                <Link href="/canvassing?revisits=1" className="text-[12.5px] font-medium text-primary hover:underline">
                  Map
                </Link>
              </h2>
              <Card>
                <ul className="divide-y divide-border">
                  {doors.map((d) => {
                    const late = d.when === "late";
                    return (
                      <li key={d.id}>
                        <Link href={`/canvassing?door=${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                          <RotateCcw className={cn("size-4 shrink-0", late ? "text-danger" : "text-warning")} aria-hidden />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-medium">{d.address ?? "A door"}</p>
                            {d.note && <p className="truncate text-[12.5px] text-muted-foreground">{d.note}</p>}
                          </div>
                          <span className={cn("shrink-0 text-[12.5px] font-medium", late ? "text-danger" : "text-muted-foreground")}>
                            {late ? "Overdue" : d.when === "today" ? fmtTz(d.at, tz, "'Today' h:mm a") : fmtTz(d.at, tz, "EEE h:mm a")}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </section>
          )}

          {finished.length > 0 && (
            <section aria-label="Finished this week">
              <h2 className="mb-2 text-[14px] font-semibold">
                Finished this week
              </h2>
              <Card>
                <ul className="divide-y divide-border">
                  {finished.map((j) => (
                    <li key={j.id}>
                      <Link
                        href={`/jobs/${j.id}`}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2"
                      >
                        <CheckCircle2
                          className="size-4 shrink-0 text-success"
                          aria-hidden
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-medium">
                            {j.customerName}
                          </p>
                          <p className="truncate text-[12.5px] text-muted-foreground">
                            {fmtTz(j.completedAt, tz, "EEE, MMM d")}
                            {j.minutes ? `, ${hm(j.minutes)} on site` : ""}
                          </p>
                        </div>
                        {j.cents > 0 && (
                          <span className="earn-chip">{dollars(j.cents)}</span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function PayTile({
  label,
  value,
  border,
  strong,
}: {
  label: string;
  value: string;
  border?: boolean;
  strong?: boolean;
}) {
  return (
    <div className={cn("p-3", border && "border-l border-border")}>
      <p className="text-[11.5px] leading-tight text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-[18px] font-semibold tabular",
          strong && "earn-figure",
        )}
      >
        {value}
      </p>
    </div>
  );
}

type Finished = {
  id: string;
  customerName: string;
  title: string | null;
  completedAt: string;
  cents: number;
  minutes: number | null;
};

type Week = {
  hasRates: boolean;
  perHourCents: number | null;
  lastPerHourCents: number | null;
  commissionCents: number;
  onSiteMinutes: number;
  jobs: number;
  days: {
    key: string;
    label: string;
    name: string;
    cents: number;
    future: boolean;
    today: boolean;
  }[];
};

const hm = (m: number) =>
  `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;

/** The number techs care about: what their commission works out to per hour on site, and how the week is going. */
function WeekCard({
  week,
  dollars,
  showLink,
}: {
  week: Week;
  dollars: (c: number) => string;
  showLink: boolean;
}) {
  const max = Math.max(1, ...week.days.map((d) => d.cents));
  const best = week.days.reduce(
    (b, d) => (d.cents > b.cents ? d : b),
    week.days[0],
  );
  const delta =
    week.perHourCents != null && week.lastPerHourCents != null
      ? week.perHourCents - week.lastPerHourCents
      : null;
  const totalOnly = week.perHourCents == null && week.commissionCents > 0;
  return (
    <section
      aria-label="This week"
      className="earn-card overflow-hidden rounded-xl border border-border"
    >
      <div className="p-4 pb-3">
        <p className="text-[12.5px] text-muted-foreground">
          {totalOnly
            ? "Commission this week"
            : "Commission per hour worked, this week"}
        </p>
        <p className="earn-figure text-[36px] font-semibold leading-tight tabular">
          {week.perHourCents != null
            ? `${dollars(week.perHourCents)}/h`
            : totalOnly
              ? dollars(week.commissionCents)
              : "—"}
        </p>
        <p className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
          {!week.hasRates ? (
            "Your commission rate isn't set yet. Ask the office to add it on your team profile."
          ) : week.perHourCents == null ? (
            totalOnly ? (
              "Tap Start and Complete at the house to see what that works out to per hour."
            ) : (
              "Tap Start and Complete on a job and it's worked out from your time at the house."
            )
          ) : delta == null ? (
            "Your commission divided by your time on site."
          ) : (
            <>
              {delta >= 0 ? (
                <TrendingUp className="size-3.5 text-success" aria-hidden />
              ) : (
                <TrendingDown className="size-3.5 text-danger" aria-hidden />
              )}
              <span>
                {delta >= 0 ? "Up" : "Down"} {dollars(Math.abs(delta))}/h on
                last week
              </span>
            </>
          )}
        </p>
      </div>
      {week.hasRates && (
        <ol
          className="grid h-28 grid-cols-7 items-end gap-1.5 px-4"
          aria-label="Commission by day"
        >
          {week.days.map((d) => (
            <li
              key={d.key}
              className="flex h-full flex-col items-center justify-end gap-1"
              title={`${d.name}: ${dollars(d.cents)}`}
            >
              <span className="sr-only">
                {d.name}: {dollars(d.cents)}
              </span>
              {(d.today || (d === best && d.cents > 0)) && d.cents > 0 && (
                <span
                  className="text-[10.5px] font-medium text-muted-foreground tabular"
                  aria-hidden
                >
                  {dollars(d.cents).replace(/\.00$/, "")}
                </span>
              )}
              <span
                aria-hidden
                className={cn(
                  "w-full rounded-t-[4px]",
                  d.future
                    ? "border border-dashed border-border"
                    : d.cents > 0
                      ? "bg-primary"
                      : "bg-border",
                )}
                style={{
                  height: d.future
                    ? 6
                    : d.cents > 0
                      ? `${Math.max(8, (d.cents / max) * 72)}px`
                      : "3px",
                }}
              />
              <span
                aria-hidden
                className={cn(
                  "text-[11px]",
                  d.today
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {d.label}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-[12.5px]">
        <span className="text-muted-foreground">
          {dollars(week.commissionCents)} from {week.jobs}{" "}
          {week.jobs === 1 ? "job" : "jobs"}
          {week.onSiteMinutes > 0 && `, ${hm(week.onSiteMinutes)} on site`}
        </span>
        {showLink && (
          <Link
            href="/field/performance"
            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-primary hover:underline"
          >
            More <ChevronRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
    </section>
  );
}

function FieldJob({
  job,
  weather,
  tz,
  pay,
  currency,
  company,
  techName,
  quo,
}: {
  company: string;
  techName: string;
  quo: boolean;
  job: J;
  weather?: WxView;
  tz: string;
  pay?: { cents: number; parts: string[] };
  currency: string;
}) {
  const dollars = (c: number) => toMoney(c, currency);
  const router = useRouter();
  const [pending, start] = useTransition();
  const e164 = toE164(job.customerPhone);
  const go = (to: "en_route" | "started" | "completed") =>
    start(async () => {
      const r = await transitionAction(
        job.id,
        to,
        undefined,
        await getLocation(),
      );
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      router.refresh();
    });
  const done = job.status === "completed";
  return (
    <li>
      <Card className={cn("overflow-hidden", done && "opacity-70")}>
        <div
          className="flex gap-3 p-4"
          style={{ borderLeft: `4px solid ${job.color ?? "var(--primary)"}` }}
        >
          <div className="w-16 shrink-0">
            <p className="text-[15px] font-semibold tabular">
              {fmtTz(job.startsAt, tz, "h:mm")}
            </p>
            <p className="text-[12px] text-muted-foreground">
              {fmtTz(job.startsAt, tz, "a")}
            </p>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <Link
                href={`/jobs/${job.id}`}
                className="text-[16px] font-semibold leading-tight hover:underline"
              >
                {job.customerName}
              </Link>
              <JobStatusBadge status={job.status} />
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-muted-foreground">
              {job.title}
              {weather && !done && <WxChip view={weather} small />}
            </p>
            {pay && (
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
                <span className="earn-chip">
                  {done ? "You earned" : "You earn"} {dollars(pay.cents)}
                </span>
                {pay.parts.join(" + ")}
              </p>
            )}
            {job.address && (
              <p className="mt-1 flex items-start gap-1 text-[13.5px]">
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                {job.address}
              </p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 border-t border-border">
          {e164 ? (
            <a
              href={`tel:${e164}`}
              className="flex h-12 items-center justify-center gap-1.5 text-[13.5px] font-medium hover:bg-surface-2"
            >
              <Phone className="size-4" /> Call
            </a>
          ) : (
            <span className="flex h-12 items-center justify-center text-[13px] text-subtle-foreground">
              No phone
            </span>
          )}
          {e164 ? (
            <a
              href={`sms:${e164}`}
              className="flex h-12 items-center justify-center gap-1.5 border-l border-border text-[13.5px] font-medium hover:bg-surface-2"
            >
              <MessageSquare className="size-4" /> Text
            </a>
          ) : (
            <span className="border-l border-border" />
          )}
          {job.address ? (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(job.address)}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-12 items-center justify-center gap-1.5 border-l border-border text-[13.5px] font-medium hover:bg-surface-2"
            >
              <Navigation className="size-4" /> Navigate
            </a>
          ) : (
            <span className="border-l border-border" />
          )}
        </div>
        {e164 && ["scheduled", "rescheduled", "en_route"].includes(job.status) && (
          <OnMyWayText jobId={job.id} quo={quo} phone={e164} customerName={job.customerName} techName={techName} company={company} address={job.address} lat={job.lat} lng={job.lng} />
        )}
        {!done && (
          <div className="border-t border-border p-3">
            {["scheduled", "rescheduled"].includes(job.status) && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  size="lg"
                  loading={pending}
                  onClick={() => go("en_route")}
                >
                  <Navigation /> On my way
                </Button>
                <Button
                  size="lg"
                  loading={pending}
                  onClick={() => go("started")}
                >
                  <Play /> Start
                </Button>
              </div>
            )}
            {job.status === "en_route" && (
              <Button
                size="lg"
                className="w-full"
                loading={pending}
                onClick={() => go("started")}
              >
                <Play /> Start job
              </Button>
            )}
            {job.status === "started" && (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href={`/jobs/${job.id}`}
                  className={buttonVariants({
                    variant: "secondary",
                    size: "lg",
                  })}
                >
                  Checklist
                </Link>
                <Button
                  size="lg"
                  loading={pending}
                  onClick={() =>
                    confirm("Mark this job complete?") && go("completed")
                  }
                >
                  <CheckCircle2 /> Complete
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </li>
  );
}

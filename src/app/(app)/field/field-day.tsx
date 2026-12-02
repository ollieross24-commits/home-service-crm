"use client";
import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Play,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { JobStatusBadge } from "@/components/crm/status";
import { toE164 } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import { transitionAction } from "../jobs/actions";
import { TimeClock } from "@/components/crm/time-clock";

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
  color: string | null;
};

function getLocation(): Promise<{ lat: number; lng: number } | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((r) =>
    navigator.geolocation.getCurrentPosition(
      (p) => r({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => r(null),
      { timeout: 4000, maximumAge: 60000 },
    ),
  );
}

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
}: {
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
}) {
  const done = today.filter((j) => j.status === "completed").length;
  const dollars = (c: number) => toMoney(c, pay?.currency ?? "CAD");
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <p className="text-[13px] text-muted-foreground">{date}</p>
        <h1 className="text-[22px] font-semibold tracking-tight">{heading}</h1>
        <p className="text-[13.5px] text-muted-foreground">
          {today.length === 0
            ? "No jobs assigned to you today."
            : `${done} of ${today.length} jobs done today`}
        </p>
      </div>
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
              {onboardingTodo === 1 ? "1 thing" : `${onboardingTodo} things`} to
              finish before you start
            </span>
            <span className="block text-[12.5px] text-muted-foreground">
              Agreements to sign and training to watch.
            </span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Link>
      )}
      {pay && (
        <section
          aria-label="Your pay"
          className="earn-card grid grid-cols-3 overflow-hidden rounded-xl border border-border"
        >
          <div className="p-3.5">
            <p className="text-[12px] text-muted-foreground">Earned today</p>
            <p className="earn-figure text-[22px] font-semibold tabular">
              {dollars(pay.todayEarnedCents)}
            </p>
          </div>
          <div className="border-l border-border p-3.5">
            <p className="text-[12px] text-muted-foreground">
              If you finish today
            </p>
            <p className="text-[22px] font-semibold tabular">
              {dollars(pay.todayCents)}
            </p>
          </div>
          <div className="border-l border-border p-3.5">
            <p className="text-[12px] text-muted-foreground">This week</p>
            <p className="text-[22px] font-semibold tabular">
              {dollars(pay.weekCents)}
            </p>
          </div>
        </section>
      )}
      {showPerformance && (
        <Link
          href="/field/performance"
          className={`${pay ? "-mt-2" : ""} inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline`}
        >
          See my performance and hourly average{" "}
          <ChevronRight className="size-3.5" aria-hidden />
        </Link>
      )}
      {clock && <TimeClock entry={clock.entry} />}
      {today.length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing on your schedule today"
            description="Jobs assigned to you will show up here."
          />
        </Card>
      ) : (
        <ol className="space-y-3">
          {today.map((j) => (
            <FieldJob
              key={j.id}
              job={j}
              tz={tz}
              pay={pay?.byJob[j.id]}
              currency={pay?.currency ?? "CAD"}
            />
          ))}
        </ol>
      )}
      {upcoming.length > 0 && (
        <div>
          <h2 className="mb-2 text-[14px] font-semibold">Coming up</h2>
          <Card>
            <ul className="divide-y divide-border">
              {upcoming.map((j) => (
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
        </div>
      )}
    </div>
  );
}

function FieldJob({
  job,
  tz,
  pay,
  currency,
}: {
  job: J;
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
            <p className="mt-0.5 text-[13.5px] text-muted-foreground">
              {job.title}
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

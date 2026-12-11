import type { Metadata } from "next";
import Link from "next/link";
import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns";
import { CalendarDays, CalendarHeart, ChevronLeft, ChevronRight, CloudSun, Route as RouteIcon, TrendingDown, UserRound } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { routeJobs } from "@/server/domain/jobs";
import { gapSuggestions } from "@/server/domain/rebook/gaps";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar, EmptyState, PageHeader } from "@/components/ui/misc";
import { RouteStops } from "@/components/crm/route-stops";
import { formatInTz, isIsoDay, shiftIsoDay, todayIso } from "@/lib/dates";
import { byPerson, kmLabel, MIN_SAVING_KM, planDay } from "@/lib/route-day";
import { GapRow } from "../../customers/due/due-list";
import { gapRow } from "../../customers/due/gap-rows";

export const metadata: Metadata = { title: "Routes" };

/**
 * The office's route planner: for one day, the shortest way round each person's unfinished jobs, compared with the
 * booked order, with Google Maps links. Read-only; nothing here moves a job or contacts anyone.
 */
export default async function RoutePlanPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const actor = await requirePagePermission("calendar.view");
  const tz = actor.timezone;
  const sp = await searchParams;
  const today = todayIso(tz);
  const date = isIsoDay(sp.date) ? sp.date : today;
  const [y, m, d] = date.split("-").map(Number);
  const from = new TZDate(y, m - 1, d, tz);
  const [rows, gaps] = await Promise.all([routeJobs(actor, new Date(from.getTime()), new Date(addDays(from, 1).getTime())), gapSuggestions(actor, { day: date })]);
  const canBook = can(actor, "jobs.create");
  // No start point: the planner tries every stop as the first one and keeps the shortest route.
  const groups = byPerson(rows).map((g) => ({ ...g, route: planDay(g.jobs) }));
  const href = (day: string) => `/calendar/route?date=${day}`;

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="sm:hidden">Routes for {formatInTz(from, tz, "EEE, MMM d")}</span>
            <span className="hidden sm:inline">Routes for {formatInTz(from, tz, "EEEE, MMMM d, yyyy")}</span>
          </>
        }
        description="The shortest way round each person's jobs that day. Planning here doesn't move any jobs or message anyone."
        actions={
          <>
            <div className="flex items-center gap-1">
              <Link href={href(shiftIsoDay(date, -1))} className={buttonVariants({ variant: "secondary", size: "icon" })} aria-label="Previous day">
                <ChevronLeft />
              </Link>
              <Link href={href(today)} className={buttonVariants({ variant: "secondary" })}>
                Today
              </Link>
              <Link href={href(shiftIsoDay(date, 1))} className={buttonVariants({ variant: "secondary", size: "icon" })} aria-label="Next day">
                <ChevronRight />
              </Link>
            </div>
            <Link href={`/calendar?view=day&date=${date}`} className={buttonVariants({ variant: "secondary" })}>
              <CalendarDays /> Calendar
            </Link>
            <Link href="/calendar/weather" className={buttonVariants({ variant: "secondary" })}>
              <CloudSun /> Weather
            </Link>
          </>
        }
      />

      {groups.length === 0 ? (
        <Card>
          <EmptyState
            icon={<RouteIcon />}
            title="Nothing to drive to this day"
            description="Booked jobs that aren't finished yet show up here, person by person, in the shortest order."
            action={
              <Link href={`/calendar?view=day&date=${date}`} className="text-[13.5px] font-medium text-primary hover:underline">
                Open the calendar
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {groups.map(({ person, route }) => {
            const n = route.stops.length;
            const key = person?.id ?? "unassigned";
            return (
              <Card key={key} role="region" aria-labelledby={`route-${key}`} className="overflow-hidden">
                <div className="flex items-start gap-3 border-b border-border px-4 py-3 sm:px-5">
                  {person ? (
                    <Avatar name={person.name} size={32} />
                  ) : (
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-border-strong text-muted-foreground" aria-hidden>
                      <UserRound className="size-4" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 id={`route-${key}`} className="truncate text-[14.5px] font-semibold leading-6">
                      {person?.name ?? "Unassigned"}
                    </h2>
                    <p className="text-[12.5px] text-muted-foreground">
                      {n === 0 ? "No stops on the map" : n === 1 ? "1 stop" : `${n} stops, about ${kmLabel(route.km)}`}
                    </p>
                    {route.savedKm >= MIN_SAVING_KM && (
                      <p className="mt-0.5 flex items-center gap-1 text-[12.5px] font-medium text-success">
                        <TrendingDown className="size-3.5 shrink-0" aria-hidden /> {kmLabel(route.savedKm)} shorter than the booked order
                      </p>
                    )}
                  </div>
                </div>
                <RouteStops route={route} tz={tz} noPinHint="To add one, edit the address and choose it from the suggestions." />
                <OnTheWayHere gaps={gaps.filter((g) => (g.person?.id ?? null) === (person?.id ?? null))} tz={tz} business={actor.organizationName} canBook={canBook} />
              </Card>
            );
          })}
        </div>
      )}

      {groups.length > 0 && (
        <p className="mt-4 text-[12px] text-subtle-foreground">Times are as booked. Distances are estimates from the map pins; Google Maps works out the actual drive.</p>
      )}
    </>
  );
}

/** Customers due for service who'd fit into this route with barely any extra driving. */
function OnTheWayHere({ gaps, tz, business, canBook }: { gaps: Awaited<ReturnType<typeof gapSuggestions>>; tz: string; business: string; canBook: boolean }) {
  if (!gaps.length) return null;
  return (
    <section aria-label="Due customers on the way" className="border-t border-border">
      <div className="px-4 pt-3 sm:px-5">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">
          <CalendarHeart className="size-3.5 text-primary" aria-hidden /> On the way · {gaps.length} due for service
        </h3>
        <p className="text-[12.5px] text-muted-foreground">Free slots on this route for customers due a visit. Nothing is booked or sent until you do it.</p>
      </div>
      <ul className="divide-y divide-border">
        {gaps.map((g) => (
          <GapRow key={g.customer.id} c={gapRow(g, { tz, business, withDay: false, withPerson: false })} canBook={canBook} />
        ))}
      </ul>
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, CloudSun, Route as RouteIcon, TrendingDown, UserRound } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import { routeJobs } from "@/server/domain/jobs";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar, EmptyState, PageHeader } from "@/components/ui/misc";
import { RouteStops } from "@/components/crm/route-stops";
import { formatInTz, isIsoDay, shiftIsoDay, todayIso } from "@/lib/dates";
import { byPerson, kmLabel, MIN_SAVING_KM, planDay } from "@/lib/route-day";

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
  const rows = await routeJobs(actor, new Date(from.getTime()), new Date(addDays(from, 1).getTime()));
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

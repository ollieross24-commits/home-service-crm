import { Fragment } from "react";
import Link from "next/link";
import { MapPinOff, Navigation } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { kmLabel, linkLabel, type DayRoute } from "@/lib/route-day";
import { fmtTz } from "@/lib/tz-input";

export type StopJob = { id: string; customerName: string; address: string | null; startsAt?: string | Date | null };

/**
 * A planned day: the stops in best order with the drive to each, the Google Maps button(s) and the jobs that aren't
 * on the map. Used by My day (in the browser) and the office's route page (on the server). Pass `tz` to show
 * each job's booked time.
 */
export function RouteStops({ route, tz, noPinHint }: { route: DayRoute<StopJob>; tz?: string; noPinHint?: string }) {
  return (
    <>
      {route.stops.length > 0 && (
        <ol className="divide-y divide-border" aria-label="Stops in best order">
          {route.stops.map(({ job, legKm }, i) => (
            <li key={job.id} className="flex items-start gap-3 px-4 py-2.5 sm:px-5">
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-semibold text-primary-soft-foreground tabular" aria-hidden>
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <Link href={`/jobs/${job.id}`} className="block truncate text-[14px] font-medium hover:text-primary hover:underline">
                  <span className="sr-only">Stop {i + 1}: </span>
                  {job.customerName}
                </Link>
                {job.address && <p className="truncate text-[12.5px] text-muted-foreground">{job.address}</p>}
              </div>
              <div className="shrink-0 text-right text-[12.5px] leading-5 tabular">
                {tz && job.startsAt && <p className="font-medium">{fmtTz(job.startsAt, tz, "h:mm a")}</p>}
                <p className="text-muted-foreground">
                  {legKm === null ? (
                    "First stop"
                  ) : (
                    <>
                      <span className="sr-only">Drive </span>
                      {kmLabel(legKm)}
                    </>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {route.links.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 sm:px-5">
          {route.links.length > 1 && <p className="w-full text-[12.5px] text-muted-foreground">Too many stops for one Google Maps link. Open each part in turn:</p>}
          {route.links.map((l) => (
            <a
              key={l.first}
              href={l.url}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: route.links.length === 1 ? "primary" : "secondary", size: "md", className: route.links.length === 1 ? "w-full sm:w-auto" : undefined })}
            >
              <Navigation aria-hidden /> {linkLabel(l, route.links.length)}
            </a>
          ))}
        </div>
      )}
      {route.unpinned.length > 0 && (
        <p className="flex items-start gap-2 border-t border-border px-4 py-2.5 text-[12.5px] text-muted-foreground sm:px-5">
          <MapPinOff className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-medium text-foreground">Not on the map:</span>{" "}
            {route.unpinned.map((j, i) => (
              <Fragment key={j.id}>
                {i > 0 && ", "}
                <Link href={`/jobs/${j.id}`} className="hover:text-primary hover:underline">
                  {j.customerName}
                </Link>
              </Fragment>
            ))}
            . {route.unpinned.length === 1 ? "The address has no map pin." : "Their addresses have no map pin."}
            {noPinHint && ` ${noPinHint}`}
          </span>
        </p>
      )}
    </>
  );
}

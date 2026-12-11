"use client";
import { useId, useMemo, useState } from "react";
import { Route as RouteIcon, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RouteStops } from "@/components/crm/route-stops";
import { getLocation } from "@/lib/geolocation";
import { hasPin, kmLabel, MIN_SAVING_KM, planDay } from "@/lib/route-day";
import type { LatLng } from "@/lib/route-plan";

type Job = { id: string; status: string; customerName: string; address: string | null; lat: number | null; lng: number | null };

/** The device's location, but without waiting forever on a permission prompt nobody answers. */
const locate = () => Promise.race([getLocation(), new Promise<null>((r) => setTimeout(() => r(null), 15_000))]);

/**
 * "Plan my route" on My day: the shortest order for today's unfinished jobs, worked out on the phone. When the tech
 * allows it, the phone's location is the starting point; it stays in the browser and is never sent to Squall.
 * Planning changes nothing on the jobs.
 */
export function RoutePlanCard({ jobs }: { jobs: Job[] }) {
  const titleId = useId();
  const [planned, setPlanned] = useState<{ start: LatLng | null } | null>(null);
  const [locating, setLocating] = useState(false);
  const open = useMemo(() => jobs.filter((j) => j.status !== "completed"), [jobs]);
  const route = useMemo(() => (planned ? planDay(open, planned.start) : null), [open, planned]);
  const onMap = open.filter(hasPin).length;
  if (onMap < 2) return null;
  const start = planned?.start ?? null;

  const plan = async () => {
    setLocating(true);
    const here = await locate();
    setLocating(false);
    setPlanned({ start: here });
  };

  return (
    <section aria-labelledby={titleId} className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex items-center gap-3 p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden>
          <RouteIcon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-[14px] font-semibold">
            Plan my route
          </h2>
          <p className="text-[12.5px] text-muted-foreground">
            {route ? `${route.stops.length} stops, about ${kmLabel(route.km)}${start ? " from where you are" : ""}` : `Best order for your ${onMap} stops today`}
          </p>
        </div>
        {route ? (
          <Button variant="ghost" size="sm" onClick={() => setPlanned(null)}>
            Hide
          </Button>
        ) : (
          <Button size="sm" loading={locating} onClick={plan}>
            Plan
          </Button>
        )}
      </div>
      {route && (
        <div className="border-t border-border">
          {route.savedKm >= MIN_SAVING_KM && (
            <p className="flex items-center gap-1.5 px-4 pt-2.5 text-[13px] font-medium text-success">
              <TrendingDown className="size-4 shrink-0" aria-hidden /> {kmLabel(route.savedKm)} shorter than the booked order
            </p>
          )}
          {!start && <p className="px-4 pt-2.5 text-[12.5px] text-muted-foreground">Couldn&apos;t get your location, so the route starts at the stop that makes the drive shortest.</p>}
          <div className="pt-1">
            <RouteStops route={route} />
          </div>
        </div>
      )}
    </section>
  );
}

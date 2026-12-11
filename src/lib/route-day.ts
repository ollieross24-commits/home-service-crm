/**
 * A day's route, built on the route planner: which jobs are on the map, the shortest order compared with the
 * booked order, the drive to each stop, and Google Maps links that say which stops they cover.
 * Pure, so the office view can run it on the server and My day can run it in the browser.
 */
import { haversineKm, mapsDirectionsUrls, planRoute, ROAD_FACTOR, routeKm, type LatLng } from "./route-plan";

/** A saving under this isn't worth pointing out. */
export const MIN_SAVING_KM = 1;

/** Any job with an id and its address's map pin (null when the address has none). */
export type Pinnable = { id: string; lat: number | null; lng: number | null };

export function hasPin<T extends Pinnable>(job: T): job is T & LatLng {
  return Number.isFinite(job.lat) && Number.isFinite(job.lng);
}

/** One Google Maps link and the first and last stop (numbered from 1) it takes in. */
export type RouteLink = { url: string; first: number; last: number };

/** Google Maps links for stops in order, from `mapsDirectionsUrls`, with the stops each link covers. */
export function mapsLinks(stops: readonly LatLng[], start?: LatLng | null): RouteLink[] {
  // Each link holds up to 11 points and the next one starts where it ended. With a start point that point
  // comes first, so link i covers stops 10i to 10i + 10; without one it covers stops 10i + 1 to 10i + 11.
  const shift = start ? 0 : 1;
  return mapsDirectionsUrls(stops, start).map((url, i) => ({
    url,
    first: Math.max(1, i * 10 + shift),
    last: Math.min(stops.length, i * 10 + 10 + shift),
  }));
}

export type DayRoute<T> = {
  /** Stops in the best order, each with the estimated drive from the stop before it (or from the start point). */
  stops: { job: T; legKm: number | null }[];
  /** Estimated driving distance of the best order. */
  km: number;
  /** The same estimate for driving the jobs in booked order. */
  bookedKm: number;
  /** How much shorter the best order is than the booked order; never below 0. */
  savedKm: number;
  links: RouteLink[];
  /** Jobs whose address has no map pin, left out of the route, in booked order. */
  unpinned: T[];
};

/**
 * Plans a day from jobs given in booked order. The planner's order is only used when it's shorter than the booked
 * order, so the suggestion is never a longer drive than what's already on the calendar.
 */
export function planDay<T extends Pinnable>(booked: readonly T[], start?: LatLng | null): DayRoute<T> {
  const pins = booked.filter(hasPin).map((job) => ({ id: job.id, lat: job.lat, lng: job.lng, job }));
  const bookedKm = routeKm(pins, start);
  const plan = planRoute(pins, start);
  const better = plan.km < bookedKm - 1e-6;
  const order = better ? plan.order : pins;
  const km = better ? plan.km : bookedKm;
  return {
    stops: order.map((s, i) => {
      const from = i > 0 ? order[i - 1] : (start ?? null);
      return { job: s.job, legKm: from ? haversineKm(from, s) * ROAD_FACTOR : null };
    }),
    km,
    bookedKm,
    savedKm: bookedKm - km,
    links: mapsLinks(order, start),
    unpinned: booked.filter((j) => !hasPin(j)),
  };
}

export type Person = { id: string; name: string };

/**
 * A day's jobs split by the person doing them: people by name, then "Unassigned" (person null) for jobs nobody is
 * on. A job with two people on it is on both their routes. Jobs keep the order they came in.
 */
export function byPerson<T extends { assignees: readonly Person[] }>(jobs: readonly T[]): { person: Person | null; jobs: T[] }[] {
  const people = new Map<string, { person: Person; jobs: T[] }>();
  const nobody: T[] = [];
  for (const job of jobs) {
    if (job.assignees.length === 0) nobody.push(job);
    for (const a of job.assignees) {
      const group = people.get(a.id) ?? { person: { id: a.id, name: a.name }, jobs: [] };
      group.jobs.push(job);
      people.set(a.id, group);
    }
  }
  const named = [...people.values()].sort((a, b) => a.person.name.localeCompare(b.person.name));
  return nobody.length ? [...named, { person: null, jobs: nobody }] : named;
}

/** "3.4 km" below 10 km, "23 km" from there. */
export function kmLabel(km: number): string {
  return km < 9.95 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** Button text for a Maps link: a single link opens the whole route; longer routes say which stops each one covers. */
export function linkLabel(link: RouteLink, links: number): string {
  return links === 1 ? "Open in Google Maps" : `Stops ${link.first}–${link.last}`;
}

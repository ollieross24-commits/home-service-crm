/**
 * Orders a day's stops so the van drives less: nearest-neighbour to start, then 2-opt to untangle crossings.
 * Straight-line distances with a road factor; good enough to order 5–30 stops, no map service needed.
 */

export type LatLng = { lat: number; lng: number };
export type Stop = LatLng & { id: string };

/** Roads wind; straight-line distance times this is a fair guess at driving distance in and around town. */
export const ROAD_FACTOR = 1.3;

const R = 6371; // km
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Driving estimate in km for visiting `stops` in order, from `start` when given. */
export function routeKm(stops: readonly LatLng[], start?: LatLng | null): number {
  let km = 0;
  let prev: LatLng | null = start ?? null;
  for (const s of stops) {
    if (prev) km += haversineKm(prev, s);
    prev = s;
  }
  return km * ROAD_FACTOR;
}

function nearestNeighbour<T extends LatLng>(stops: readonly T[], from: LatLng): T[] {
  const left = [...stops];
  const out: T[] = [];
  let at = from;
  while (left.length) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < left.length; i++) {
      const d = haversineKm(at, left[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    at = left[best];
    out.push(left.splice(best, 1)[0]);
  }
  return out;
}

/** Reverses stretches of the route while that shortens it (open path; the start point stays fixed). */
function twoOpt<T extends LatLng>(route: T[], start: LatLng | null): T[] {
  const r = [...route];
  const pt = (i: number): LatLng | null => (i < 0 ? start : r[i]);
  const d = (a: LatLng | null, b: LatLng | null) => (a && b ? haversineKm(a, b) : 0);
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    for (let i = start ? 0 : 1; i < r.length - 1; i++) {
      for (let k = i + 1; k < r.length; k++) {
        // Edges (i-1 → i) and (k → k+1) become (i-1 → k) and (i → k+1).
        const before = d(pt(i - 1), r[i]) + (k + 1 < r.length ? d(r[k], r[k + 1]) : 0);
        const after = d(pt(i - 1), r[k]) + (k + 1 < r.length ? d(r[i], r[k + 1]) : 0);
        if (after + 1e-9 < before) {
          r.splice(i, k - i + 1, ...r.slice(i, k + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return r;
}

/**
 * The shortest order found for `stops`. With a start point (the shop, or where the crew is) the route leaves from
 * there; without one, every stop is tried as the first and the best route kept.
 */
export function planRoute<T extends Stop>(stops: readonly T[], start?: LatLng | null): { order: T[]; km: number } {
  if (stops.length <= 1) return { order: [...stops], km: routeKm(stops, start) };
  const firsts = start ? [start] : stops;
  let best: T[] = [...stops];
  let bestKm = Infinity;
  for (const f of firsts) {
    const seed = start ? nearestNeighbour(stops, f) : [f as T, ...nearestNeighbour(stops.filter((s) => s !== f), f)];
    const route = twoOpt(seed, start ?? null);
    const km = routeKm(route, start);
    if (km < bestKm - 1e-9) {
      bestKm = km;
      best = route;
    }
  }
  return { order: best, km: bestKm };
}

/**
 * Google Maps driving directions through the stops, split into links of at most 10 stops (Maps allows 9 stops
 * between the start and the end of one link). Each link after the first starts where the last one ended.
 */
export function mapsDirectionsUrls(stops: readonly LatLng[], start?: LatLng | null): string[] {
  const pts = [...(start ? [start] : []), ...stops];
  if (pts.length < 2) return stops.length === 1 ? [`https://www.google.com/maps/dir/?api=1&destination=${ll(stops[0])}&travelmode=driving`] : [];
  const urls: string[] = [];
  for (let i = 0; i < pts.length - 1; i += 10) {
    const leg = pts.slice(i, i + 11);
    const [origin, ...rest] = leg;
    const destination = rest.pop()!;
    const way = rest.length ? `&waypoints=${rest.map(ll).join("%7C")}` : "";
    urls.push(`https://www.google.com/maps/dir/?api=1&origin=${ll(origin)}&destination=${ll(destination)}${way}&travelmode=driving`);
  }
  return urls;
}

const ll = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

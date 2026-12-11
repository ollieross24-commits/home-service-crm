/** Canvass statuses the app sets itself ("New lead" pins); reps don't pick these at the door. */
export const SYSTEM_CANVASS_STATUSES: readonly string[] = ["lead"];

/**
 * When a door or an area can be knocked again. Knocked in the last 3 months: don't. 3 to 4 months: almost.
 * After 4 months, or never knocked: good to go.
 */
export const REST_DAYS = 90;
export const READY_DAYS = 120;
export type KnockState = "rest" | "almost" | "ready";
export const KNOCK_STATE: Record<KnockState, { label: string; color: string }> = {
  rest: { label: "Don't knock", color: "#dc2626" },
  almost: { label: "Almost ready", color: "#d97706" },
  ready: { label: "Good to knock", color: "#16a34a" },
};
const DAY = 86_400_000;
export function knockState(last: string | Date | null | undefined, now = Date.now()): KnockState {
  if (!last) return "ready";
  const days = (now - new Date(last).getTime()) / DAY;
  return days < REST_DAYS ? "rest" : days < READY_DAYS ? "almost" : "ready";
}
/** The day an area or door turns amber (3 months) and green (4 months) after it was last knocked. */
export function knockDates(last: string | Date) {
  const t = new Date(last).getTime();
  return { almost: new Date(t + REST_DAYS * DAY), ready: new Date(t + READY_DAYS * DAY) };
}

/** Ray casting; polygon as [lat, lng] points. Fine at street scale. */
export function inPolygon(lat: number, lng: number, poly: readonly (readonly [number, number])[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function bounds(poly: readonly (readonly [number, number])[]) {
  const lats = poly.map((p) => p[0]);
  const lngs = poly.map((p) => p[1]);
  return { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) };
}

/** "12 Queen St" → "Queen St": the street a door is on, for session summaries. */
export function streetOf(address: string | null | undefined) {
  const first = (address ?? "").split(",")[0].trim();
  return first.replace(/^\d+[a-z]?\s+/i, "").trim() || null;
}

/**
 * "Knock nearby": where to open the door map, from `?lat=&lng=&z=`. Null unless both are real coordinates.
 * The zoom defaults to street level and stays within what the map can show.
 */
export function focusPoint(sp: { lat?: string | string[]; lng?: string | string[]; z?: string | string[] }): { lat: number; lng: number; zoom: number } | null {
  const one = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
  const lat = one(sp.lat);
  const lng = one(sp.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  const z = Math.round(one(sp.z));
  return { lat, lng, zoom: Number.isFinite(z) ? Math.min(19, Math.max(3, z)) : 18 };
}

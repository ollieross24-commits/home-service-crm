import "server-only";
import { PROVINCES } from "@/lib/provinces";

/** A place found by address search or by tapping the map. */
export type Place = {
  label: string;
  line1: string | null;
  city: string | null;
  province: string | null; // 2-letter code when it's a Canadian province or territory
  postalCode: string | null;
  country: string | null; // ISO 2-letter
  lat: number;
  lng: number;
  /** For a tap on the map: where the matched building really is, so a pin can snap onto it. */
  match?: { lat: number; lng: number };
};

export interface Geocoder {
  readonly name: string;
  search(q: string, near?: { lat: number; lng: number } | null): Promise<Place[]>;
  reverse(lat: number, lng: number): Promise<Place | null>;
}

// Quebec isn't in the payroll list, but addresses there are real.
const PROVINCE_CODES = new Map<string, string>([...PROVINCES, ["QC", "Quebec"]].map(([code, name]) => [name.toLowerCase(), code]));

/** Rough centre of each province, to rank nearby addresses first. */
export const PROVINCE_CENTRES: Record<string, { lat: number; lng: number }> = {
  PE: { lat: 46.25, lng: -63.13 }, NS: { lat: 44.68, lng: -63.6 }, NB: { lat: 46.0, lng: -66.0 }, NL: { lat: 47.56, lng: -52.71 },
  QC: { lat: 46.81, lng: -71.21 }, ON: { lat: 43.7, lng: -79.4 }, MB: { lat: 49.9, lng: -97.14 }, SK: { lat: 52.13, lng: -106.67 },
  AB: { lat: 51.05, lng: -114.07 }, BC: { lat: 49.28, lng: -123.12 }, YT: { lat: 60.72, lng: -135.06 }, NT: { lat: 62.45, lng: -114.37 }, NU: { lat: 63.75, lng: -68.52 },
};

type PhotonProps = { housenumber?: string; street?: string; name?: string; city?: string; town?: string; village?: string; locality?: string; district?: string; county?: string; state?: string; postcode?: string; countrycode?: string };
type PhotonFeature = { geometry: { coordinates: [number, number] }; properties: PhotonProps };

export function placeFromPhoton(f: PhotonFeature): Place {
  const p = f.properties;
  const street = p.street ?? (p.housenumber ? null : p.name) ?? null;
  const line1 = p.housenumber && street ? `${p.housenumber} ${street}` : (street ?? p.name ?? null);
  const city = p.city ?? p.town ?? p.village ?? p.locality ?? p.district ?? p.county ?? null;
  const province = p.state ? (PROVINCE_CODES.get(p.state.toLowerCase()) ?? null) : null;
  const postalCode = p.postcode ? p.postcode.toUpperCase() : null;
  const [lng, lat] = f.geometry.coordinates;
  return {
    label: [line1, city, province ?? p.state, postalCode].filter(Boolean).join(", "),
    line1,
    city,
    province,
    postalCode,
    country: p.countrycode?.toUpperCase() ?? null,
    lat,
    lng,
  };
}

// Small in-memory cache: the same street gets looked up while someone types, and pins are tapped twice.
const cache = new Map<string, unknown>();
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  if (cache.has(key)) return cache.get(key) as T;
  const v = await load();
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  cache.set(key, v);
  return v;
}

async function photonGet(path: string): Promise<PhotonFeature[]> {
  const res = await fetch(`https://photon.komoot.io${path}`, {
    headers: { "User-Agent": "Squall field-service CRM", Accept: "application/json" },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Address lookup failed (${res.status})`);
  const body = (await res.json()) as { features?: PhotonFeature[] };
  return body.features ?? [];
}

/** OpenStreetMap data through Photon: free, no key, made for search-as-you-type. */
export const photonGeocoder: Geocoder = {
  name: "photon",
  async search(q, near) {
    const query = q.trim();
    if (query.length < 3) return [];
    const bias = near ? `&lat=${near.lat.toFixed(3)}&lon=${near.lng.toFixed(3)}` : "";
    return cached(`s:${query.toLowerCase()}${bias}`, async () =>
      (await photonGet(`/api/?q=${encodeURIComponent(query)}&limit=6&lang=en${bias}`)).map(placeFromPhoton).filter((p) => p.line1),
    );
  },
  async reverse(lat, lng) {
    return cached(`r:${lat.toFixed(5)},${lng.toFixed(5)}`, async () => {
      const f = (await photonGet(`/reverse?lat=${lat}&lon=${lng}&limit=1&lang=en`))[0];
      return f ? placeFromPhoton(f) : null;
    });
  },
};

/** Deterministic stand-in for tests and offline development (GEOCODER=fake). */
export const fakeGeocoder: Geocoder = {
  name: "fake",
  async search(q) {
    const line1 = q.split(",")[0].trim();
    if (line1.length < 3) return [];
    return [{ label: `${line1}, Charlottetown, PE, C1A 1A1`, line1, city: "Charlottetown", province: "PE", postalCode: "C1A 1A1", country: "CA", lat: 46.2382, lng: -63.1311 }];
  },
  async reverse(lat, lng) {
    // Houses sit on a 0.0001° grid (about 10 m), so a tap snaps to the nearest one.
    const hl = Math.round(lat * 10_000) / 10_000;
    const hg = Math.round(lng * 10_000) / 10_000;
    const n = (Math.abs(Math.round(hl * 10_000 + hg * 10_000)) % 90) + 10;
    return { label: `${n} Test Rd, Charlottetown, PE, C1A 1A1`, line1: `${n} Test Rd`, city: "Charlottetown", province: "PE", postalCode: "C1A 1A1", country: "CA", lat: hl, lng: hg };
  },
};

let override: Geocoder | null = null;
export const geocoder = (): Geocoder => override ?? (process.env.GEOCODER === "fake" ? fakeGeocoder : photonGeocoder);
export function setGeocoderForTests(g: Geocoder | null) {
  override = g;
}

/** Address search that never throws: a lookup outage just means no suggestions. */
export async function searchPlaces(q: string, near?: { lat: number; lng: number } | null): Promise<Place[]> {
  try {
    return await geocoder().search(q, near);
  } catch {
    return [];
  }
}

export async function placeAt(lat: number, lng: number): Promise<Place | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  try {
    const p = await geocoder().reverse(lat, lng);
    // The lookup returns where the matched street or building is; keep the spot they actually tapped.
    return p ? { ...p, lat, lng, match: { lat: p.lat, lng: p.lng } } : null;
  } catch {
    return null;
  }
}

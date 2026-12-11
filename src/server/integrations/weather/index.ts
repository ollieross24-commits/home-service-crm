import "server-only";
import { after } from "next/server";
import { eq, inArray, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { weatherForecasts } from "@/server/db/schema";
import { parseMet, type WxCell, type WxPoint } from "@/lib/weather";

/**
 * Forecasts from MET Norway's Locationforecast 2.0: free, no key, and allowed in commercial apps as long as
 * requests identify the app, honour the Expires header and the data is credited ("MET Norway", CC BY 4.0).
 * Each 0.1° cell is downloaded at most once per Expires period and shared by every business in it, in the
 * weather_forecasts table, so pages read the database, not the network.
 */
const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
/** Pages wait for weather, so a slow answer is dropped and the stored forecast (if any) is used. */
const TIMEOUT_MS = 2500;
const MIN_TTL = 30 * 60_000;
const MAX_TTL = 3 * 3600_000;
/** After a failed download, wait this long before asking again. */
const RETRY_AFTER_FAILURE = 10 * 60_000;
/** A forecast older than this is too stale to plan with. */
const MAX_AGE = 12 * 3600_000;
/** Most cells looked up at once, so a busy calendar never sets off dozens of downloads. */
export const MAX_CELLS = 12;

/** Tests and offline runs read only what's stored. */
const offline = () => process.env.WEATHER_OFFLINE === "1" || Boolean(process.env.VITEST);

function userAgent() {
  const site = process.env.APP_URL || "https://home-service-crm-nu.vercel.app";
  return `Squall/1.0 (+${site})`;
}

function expiresFrom(header: string | null, now: number): Date {
  const at = header ? Date.parse(header) : Number.NaN;
  const ms = Number.isNaN(at) ? MIN_TTL : Math.min(MAX_TTL, Math.max(MIN_TTL, at - now));
  return new Date(now + ms);
}

type Download = { status: "fresh"; points: WxPoint[]; expires: Date; lastModified: string | null } | { status: "unchanged"; expires: Date } | { status: "failed" };

async function download(cell: WxCell, lastModified: string | null): Promise<Download> {
  try {
    const res = await fetch(`${MET_URL}?lat=${cell.lat.toFixed(1)}&lon=${cell.lng.toFixed(1)}`, {
      headers: { "User-Agent": userAgent(), Accept: "application/json", ...(lastModified ? { "If-Modified-Since": lastModified } : {}) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const expires = expiresFrom(res.headers.get("expires"), Date.now());
    if (res.status === 304) return { status: "unchanged", expires };
    if (!res.ok) return { status: "failed" };
    const points = parseMet(await res.json());
    return points ? { status: "fresh", points, expires, lastModified: res.headers.get("last-modified") } : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

/** Downloads already under way in this server process, so two pages asking at once share one request. */
const inFlight = new Map<string, Promise<WxPoint[] | null>>();

async function refresh(cell: WxCell, stored: typeof weatherForecasts.$inferSelect | undefined): Promise<WxPoint[] | null> {
  const db = systemDb();
  const got = await download(cell, stored?.points ? stored.lastModified : null);
  const now = new Date();
  if (got.status === "fresh") {
    const row = { lat: cell.lat, lng: cell.lng, points: got.points, fetchedAt: now, expiresAt: got.expires, lastModified: got.lastModified, updatedAt: now };
    await db
      .insert(weatherForecasts)
      .values({ cell: cell.key, ...row })
      .onConflictDoUpdate({ target: weatherForecasts.cell, set: row });
    return got.points;
  }
  if (got.status === "unchanged" && stored) {
    // MET says the stored forecast is still the latest one.
    await db.update(weatherForecasts).set({ fetchedAt: now, expiresAt: got.expires, updatedAt: now }).where(eq(weatherForecasts.cell, cell.key));
    return stored.points;
  }
  const retry = new Date(now.getTime() + RETRY_AFTER_FAILURE);
  await db
    .insert(weatherForecasts)
    .values({ cell: cell.key, lat: cell.lat, lng: cell.lng, expiresAt: retry })
    .onConflictDoUpdate({ target: weatherForecasts.cell, set: { expiresAt: retry, updatedAt: now } });
  return null;
}

/** One download per cell at a time in this process, however many pages ask. */
function refreshOnce(c: WxCell, stored: typeof weatherForecasts.$inferSelect | undefined): Promise<WxPoint[] | null> {
  let job = inFlight.get(c.key);
  if (!job) {
    job = refresh(c, stored)
      .catch(() => null)
      .finally(() => inFlight.delete(c.key));
    inFlight.set(c.key, job);
  }
  return job;
}

/** Runs after the response is sent, so pages never wait for a refresh they don't need. */
function afterResponse(work: () => Promise<unknown>) {
  try {
    after(work);
  } catch {
    // Outside a request (a script): just let it run.
    void work().catch(() => {});
  }
}

/**
 * Forecast steps for each cell. A stored forecast is used straight away, even past its Expires time (then it's
 * refreshed after the response, for the next page). Only a cell with nothing usable stored waits for MET, and
 * only up to the timeout; a cell MET can't answer for is left out of the map.
 */
export async function forecasts(cells: readonly (WxCell | null | undefined)[]): Promise<Map<string, WxPoint[]>> {
  const want = [...new Map(cells.filter((c): c is WxCell => Boolean(c)).map((c) => [c.key, c])).values()].slice(0, MAX_CELLS);
  const out = new Map<string, WxPoint[]>();
  if (!want.length) return out;
  const rows = await systemDb()
    .select()
    .from(weatherForecasts)
    .where(inArray(weatherForecasts.cell, want.map((c) => c.key)));
  const stored = new Map(rows.map((r) => [r.cell, r]));
  const now = Date.now();
  const missing: WxCell[] = [];
  const expired: WxCell[] = [];
  for (const c of want) {
    const r = stored.get(c.key);
    const usable = Boolean(r?.points?.length && r.fetchedAt && now - r.fetchedAt.getTime() < MAX_AGE);
    if (usable) out.set(c.key, r!.points!);
    // Still fresh, or waiting out a failed download.
    if (r && r.expiresAt.getTime() > now) continue;
    (usable ? expired : missing).push(c);
  }
  if (offline()) return out;
  if (expired.length) afterResponse(() => Promise.all(expired.map((c) => refreshOnce(c, stored.get(c.key)))));
  await Promise.all(
    missing.map(async (c) => {
      const points = await refreshOnce(c, stored.get(c.key));
      if (points?.length) out.set(c.key, points);
    }),
  );
  return out;
}

/** Drops forecasts nobody has looked at for a week (cells of businesses that moved or left). */
export async function pruneForecasts() {
  await systemDb().delete(weatherForecasts).where(sql`${weatherForecasts.updatedAt} < now() - interval '7 days'`);
}

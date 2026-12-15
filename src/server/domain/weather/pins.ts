import "server-only";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { withSystemTenant } from "@/server/db/client";
import { addresses, jobs, organizations } from "@/server/db/schema";
import { PROVINCE_CENTRES, searchPlaces } from "@/server/integrations/geocoding";

/**
 * A job's weather is the weather where the job is, which needs its address on the map. Addresses typed in by hand have
 * no point yet, so they're looked up here (near the business, since results nearest it are the likeliest) and saved.
 * Never throws: a failed lookup leaves the job on the business's forecast.
 */
const tried = new Map<string, number>();
const RETRY_MS = 30 * 60_000;

async function pinAddressRows(organizationId: string, rows: { id: string; line1: string; city: string | null; province: string | null; postalCode: string | null; country: string; orgProvince: string | null }[]) {
  for (const a of rows) {
    if (Date.now() - (tried.get(a.id) ?? 0) < RETRY_MS) continue;
    tried.set(a.id, Date.now());
    const near = PROVINCE_CENTRES[a.province ?? a.orgProvince ?? "PE"] ?? PROVINCE_CENTRES.PE;
    const hit = (await searchPlaces([a.line1, a.city, a.province, a.postalCode, a.country === "US" ? "USA" : "Canada"].filter(Boolean).join(", "), near))[0];
    if (!hit) continue;
    await withSystemTenant({ organizationId }, (tx) => tx.update(addresses).set({ lat: hit.lat, lng: hit.lng }).where(and(eq(addresses.id, a.id), isNull(addresses.lat)))).catch(() => null);
  }
}

const cols = { id: addresses.id, line1: addresses.line1, city: addresses.city, province: addresses.province, postalCode: addresses.postalCode, country: addresses.country, orgProvince: organizations.province };

/** Pins the address of one job, right after it's booked. */
export async function pinJobAddress(organizationId: string, jobId: string) {
  try {
    const rows = await withSystemTenant({ organizationId }, (tx) =>
      tx
        .select(cols)
        .from(jobs)
        .innerJoin(addresses, eq(addresses.id, jobs.addressId))
        .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
        .where(and(eq(jobs.id, jobId), eq(jobs.organizationId, organizationId), isNull(addresses.lat), isNull(addresses.deletedAt))),
    );
    await pinAddressRows(organizationId, rows);
  } catch {
    /* weather falls back to the business's forecast */
  }
}

/** Pins the addresses of jobs coming up this week that never got a point (a few at a time, so a page never waits long). */
export async function pinUpcomingJobAddresses(organizationId: string, days = 7, limit = 4) {
  try {
    const rows = await withSystemTenant({ organizationId }, (tx) =>
      tx
        .selectDistinct(cols)
        .from(jobs)
        .innerJoin(addresses, eq(addresses.id, jobs.addressId))
        .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
        .where(
          and(
            eq(jobs.organizationId, organizationId),
            isNull(jobs.deletedAt),
            isNull(addresses.lat),
            isNull(addresses.deletedAt),
            inArray(jobs.status, ["scheduled", "rescheduled"]),
            gte(jobs.startsAt, sql`now()`),
            lt(jobs.startsAt, sql`now() + (${days} * interval '1 day')`),
          ),
        )
        .limit(limit),
    );
    await pinAddressRows(organizationId, rows);
  } catch {
    /* ignore */
  }
}

import "server-only";
import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { systemDb } from "@/server/db/client";

/**
 * Fixed-window rate limit stored in Postgres (shared across server instances).
 * Returns true when the request is allowed.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const now = Date.now();
  const rows = await systemDb().execute<{ count: number }>(sql`
    insert into rate_limit (key, count, last_request) values (${key}, 1, ${now})
    on conflict (key) do update set
      count = case when rate_limit.last_request < ${now - windowSeconds * 1000} then 1 else rate_limit.count + 1 end,
      last_request = case when rate_limit.last_request < ${now - windowSeconds * 1000} then ${now} else rate_limit.last_request end
    returning count
  `);
  return Number(rows[0].count) <= max;
}

/**
 * Forgets counts nobody needs any more. The longest limit lasts a day. Keys hold visitors' addresses, and anyone can
 * make new ones, so they aren't kept longer than that takes.
 */
export async function sweepRateLimits(now = Date.now()): Promise<number> {
  const gone = await systemDb().execute(sql`delete from rate_limit where last_request < ${now - 2 * 86400_000} returning 1`);
  return gone.length;
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}

export async function userAgent(): Promise<string | null> {
  return (await headers()).get("user-agent");
}

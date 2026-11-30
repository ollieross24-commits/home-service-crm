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

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}

export async function userAgent(): Promise<string | null> {
  return (await headers()).get("user-agent");
}

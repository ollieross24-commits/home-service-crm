import { NextResponse } from "next/server";
import { isNull } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { generateDueVisitJobs, processRenewals } from "@/server/domain/plans";
import { processEvents } from "@/server/events/processor";

// Daily housekeeping for every business: create jobs for upcoming plan visits, renewal reminders, renewals/expiry.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const orgs = await systemDb().select({ id: organizations.id }).from(organizations).where(isNull(organizations.deletedAt));
  const results: Record<string, unknown> = {};
  for (const o of orgs) {
    try {
      const jobsCreated = await generateDueVisitJobs(o.id);
      const renewals = await processRenewals(o.id);
      results[o.id] = { jobsCreated, ...renewals };
    } catch (e) {
      results[o.id] = { error: e instanceof Error ? e.message : String(e) };
    }
  }
  const events = await processEvents({ limit: 1000 });
  return NextResponse.json({ results, events });
}

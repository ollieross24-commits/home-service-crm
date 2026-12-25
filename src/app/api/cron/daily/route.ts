import { NextResponse } from "next/server";
import { isNull } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { generateDueVisitJobs, processRenewals } from "@/server/domain/plans";
import { sendRevisitReminders } from "@/server/domain/canvassing";
import { syncCommissions } from "@/server/domain/affiliates/sync";
import { processEvents } from "@/server/events/processor";
import { clearAdClicks } from "@/server/domain/outbound/ads";
import { recheckSites } from "@/server/domain/outbound/sites";
import { recordMrrSnapshot } from "@/server/domain/platform/revenue";
import { pruneForecasts } from "@/server/integrations/weather";
import { clearFormFiles } from "@/server/domain/outbound/form-files";
import { sweepRateLimits } from "@/server/security/rate-limit";

// Daily housekeeping for every business: plan visit jobs, renewal reminders, renewals/expiry, door come-back reminders.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const orgs = await systemDb().select({ id: organizations.id }).from(organizations).where(isNull(organizations.deletedAt));
  const results: Record<string, unknown> = {};
  for (const o of orgs) {
    try {
      const jobsCreated = await generateDueVisitJobs(o.id);
      const renewals = await processRenewals(o.id);
      const doorReminders = await sendRevisitReminders(o.id);
      results[o.id] = { jobsCreated, ...renewals, doorReminders };
    } catch (e) {
      results[o.id] = { error: e instanceof Error ? e.message : String(e) };
    }
  }
  const events = await processEvents({ limit: 1000 });
  // Squall's own MRR, once a day, for the admin console's revenue history.
  const mrr = await recordMrrSnapshot().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  // Commission on what referred clients paid.
  const affiliates = await syncCommissions().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  // Weather forecasts for areas nobody has looked at in a week.
  const weather = await pruneForecasts().then(
    () => "pruned",
    (e) => ({ error: e instanceof Error ? e.message : String(e) }),
  );
  // Whether the agency's own web address still leads here.
  const sites = await recheckSites().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  const limits = await sweepRateLimits().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  // Files somebody added to a form and never sent in.
  const formFiles = await clearFormFiles().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  // Ad clicks too old for Google or Meta to do anything with.
  const adClicks = await clearAdClicks().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  return NextResponse.json({ results, events, mrr, affiliates, weather, sites, limits, formFiles, adClicks });
}

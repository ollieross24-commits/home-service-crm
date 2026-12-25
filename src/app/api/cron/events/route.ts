import { NextResponse } from "next/server";
import { processEvents } from "@/server/events/processor";
import { automationTick } from "@/server/automations/engine";
import { processDueLeadResponses } from "@/server/domain/lead-response";
import { processCampaigns } from "@/server/domain/marketing";
import { runTimed } from "@/server/events/heartbeat";

// Call this as often as the host allows (Vercel's free plan: once a day; any outside pinger can do it every few minutes): event delivery safety net, then automations (reminders, follow-ups).
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const summary = await processEvents({ limit: 500 });
  const automations = await automationTick();
  const campaigns = await processCampaigns();
  const leadResponses = await processDueLeadResponses();
  const timed = await runTimed();
  return NextResponse.json({ ...summary, automations, campaigns, leadResponses, timed });
}

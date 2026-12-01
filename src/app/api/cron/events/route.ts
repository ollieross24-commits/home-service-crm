import { NextResponse } from "next/server";
import { processEvents } from "@/server/events/processor";
import { automationTick } from "@/server/automations/engine";

// Vercel Cron calls this every minute: event delivery safety net, then automations (reminders, follow-ups).
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const summary = await processEvents({ limit: 500 });
  const automations = await automationTick();
  return NextResponse.json({ ...summary, automations });
}

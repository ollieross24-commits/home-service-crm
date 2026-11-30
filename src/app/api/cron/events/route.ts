import { NextResponse } from "next/server";
import { processEvents } from "@/server/events/processor";

// Vercel Cron calls this every minute as a safety net for event delivery.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const summary = await processEvents({ limit: 500 });
  return NextResponse.json(summary);
}

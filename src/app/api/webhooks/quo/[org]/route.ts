import { NextResponse, after } from "next/server";
import { parseQuoEvent, verifyQuoSignature } from "@/server/integrations/sms/quo";
import { getConnection } from "@/server/integrations/credentials";
import type { QuoMeta, QuoSecret } from "@/server/integrations/sms/quo-connect";
import { handleSmsEvent } from "@/server/domain/inbox";

// Speed-to-lead and missed-call texts wait out their delay inside this request (Next `after`), so the function must be allowed to live that long.
export const maxDuration = 300;

// Quo webhook for one business that connected its own Quo account. Signed with that business's own secret.
export async function POST(req: Request, { params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!/^[0-9a-f-]{36}$/.test(org)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const c = await getConnection<QuoMeta, QuoSecret>(org, "quo").catch(() => null);
  // Messages and each kind of call event are signed with their own key; any of this business's keys may sign.
  const secrets = [c?.secret?.webhookKey, ...(c?.secret?.extraKeys ?? [])].filter((k): k is string => !!k);
  if (!secrets.length) return NextResponse.json({ error: "Quo webhooks are not set up for this business" }, { status: 503 });
  const raw = await req.text();
  const sig = req.headers.get("openphone-signature");
  if (!secrets.some((k) => verifyQuoSignature(raw, sig, k))) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad body" }, { status: 400 });
  }
  try {
    const result = await handleSmsEvent("quo", parseQuoEvent(payload), payload, org);
    // A missed call was just queued: stay alive to send its text once the wait is up (the daily cron is only the backstop).
    if (result === "queued") after(async () => void (await (await import("@/server/domain/lead-response")).settleLeadResponses()));
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error("quo webhook failed", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { parseQuoEvent, verifyQuoSignature } from "@/server/integrations/sms/quo";
import { getConnection } from "@/server/integrations/credentials";
import type { QuoMeta, QuoSecret } from "@/server/integrations/sms/quo-connect";
import { handleSmsEvent } from "@/server/domain/inbox";

// Quo webhook for one business that connected its own Quo account. Signed with that business's own secret.
export async function POST(req: Request, { params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!/^[0-9a-f-]{36}$/.test(org)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const c = await getConnection<QuoMeta, QuoSecret>(org, "quo").catch(() => null);
  const secret = c?.secret?.webhookKey;
  if (!secret) return NextResponse.json({ error: "Quo webhooks are not set up for this business" }, { status: 503 });
  const raw = await req.text();
  if (!verifyQuoSignature(raw, req.headers.get("openphone-signature"), secret)) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad body" }, { status: 400 });
  }
  try {
    return NextResponse.json({ received: true, result: await handleSmsEvent("quo", parseQuoEvent(payload), payload, org) });
  } catch (e) {
    console.error("quo webhook failed", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}

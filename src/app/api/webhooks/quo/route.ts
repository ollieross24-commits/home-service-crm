import { NextResponse } from "next/server";
import { smsProvider } from "@/server/integrations/sms";
import { handleSmsEvent } from "@/server/domain/inbox";

// Quo webhook (message.received, message.delivered). The raw body is needed to check the signature.
export async function POST(req: Request) {
  const provider = smsProvider();
  if (!process.env.QUO_WEBHOOK_SECRET && provider.name === "quo") return NextResponse.json({ error: "Quo webhooks are not set up" }, { status: 503 });
  const raw = await req.text();
  let ev;
  try {
    ev = provider.parseWebhook(raw, req.headers);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  try {
    const result = await handleSmsEvent(provider.name, ev, JSON.parse(raw));
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error("quo webhook failed", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}

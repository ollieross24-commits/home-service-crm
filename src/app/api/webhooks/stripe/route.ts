import { NextResponse } from "next/server";
import { paymentProvider } from "@/server/integrations/payments";
import { handleProviderEvent } from "@/server/domain/payments";

// Stripe webhook. The raw body is required for signature verification.
export async function POST(req: Request) {
  const provider = paymentProvider();
  if (!provider.isConfigured()) return NextResponse.json({ error: "Stripe is not connected" }, { status: 503 });
  const raw = await req.text();
  let parsed;
  try {
    parsed = await provider.parseWebhook(raw, req.headers.get("stripe-signature"));
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  try {
    const result = await handleProviderEvent("stripe", parsed.eventId, parsed.type, parsed.payload, parsed.normalized, parsed.account);
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error("stripe webhook failed", e);
    // 500 makes Stripe retry later; the event is stored and will be processed idempotently.
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}

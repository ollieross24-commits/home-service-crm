import { NextResponse } from "next/server";
import { billingProvider, billingReady } from "@/server/integrations/billing";
import { applyBillingUpdate } from "@/server/domain/billing";

// Stripe Billing events for businesses' CRM subscriptions (customer.subscription.*, checkout.session.completed).
export async function POST(req: Request) {
  const p = billingProvider();
  if (!(await billingReady())) return NextResponse.json({ error: "Billing is not set up" }, { status: 503 });
  const raw = await req.text();
  let u;
  try {
    u = await p.parseWebhook(raw, req.headers.get("stripe-signature"));
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!u) return NextResponse.json({ received: true, result: "ignored" });
  try {
    return NextResponse.json({ received: true, result: await applyBillingUpdate(u, JSON.parse(raw)) });
  } catch (e) {
    console.error("billing webhook failed", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}

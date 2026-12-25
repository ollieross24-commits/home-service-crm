import { NextResponse } from "next/server";
import { visitorBase } from "@/server/visitor-address";
import { BACK } from "@/lib/shop";
import { leaveOrder } from "@/server/domain/outbound/orders";

/** Stripe's back button leads here. What they were holding is for sale again, and they go back to where they were. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const to = new URL(req.url).searchParams.get("to") ?? "";
  const left = await leaveOrder(token).catch((e) => (console.error(e), false));
  // Nowhere to go back to, or it may have been paid after all: their order page knows.
  const path = left && BACK.test(to) ? to : `/order/${encodeURIComponent(token)}`;
  return NextResponse.redirect(`${await visitorBase()}${path}`, { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

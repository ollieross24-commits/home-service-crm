import { NextResponse } from "next/server";
import { visitorBase } from "@/server/visitor-address";
import { buyerCardChanged } from "@/server/domain/outbound";
import { rateLimit } from "@/server/security/rate-limit";

/** Stripe sends them here after they add another card. It's used from now on, and an open bill is paid with it right away. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (await rateLimit(`card:${token.slice(0, 80)}`, 12, 3600)) await buyerCardChanged(token).catch((e) => console.error("card changed", e));
  return NextResponse.redirect(`${await visitorBase()}/order/${encodeURIComponent(token)}`, { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

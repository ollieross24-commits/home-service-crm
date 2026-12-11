import { NextResponse, type NextRequest } from "next/server";
import { referralLanding } from "@/server/domain/referrals";
import { rateLimit, clientIp } from "@/server/security/rate-limit";

/** A customer's "refer a neighbour" link: opens the business's quote form with the code attached. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!(await rateLimit(`refer:${(await clientIp()) ?? "unknown"}`, 60, 600))) return new NextResponse("Too many requests", { status: 429 });
  const to = await referralLanding(code.toUpperCase());
  return NextResponse.redirect(new URL(to ?? "/", req.url), 302);
}

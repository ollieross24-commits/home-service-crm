import { NextResponse, type NextRequest } from "next/server";
import { recordScan } from "@/server/domain/marketing/tracking";

/** A tracked QR code or short link: count the scan, then open the quote form with the code attached. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const to = await recordScan(code.toLowerCase());
  return NextResponse.redirect(new URL(to ?? "/", req.url), 302);
}

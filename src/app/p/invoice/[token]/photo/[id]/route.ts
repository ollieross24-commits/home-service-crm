import { NextResponse } from "next/server";
import { publicInvoicePairs, publicPairPhoto } from "@/server/domain/files/pairs";

/** A before or after photo on a customer's invoice page: reachable only through that page's link. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const img = await publicPairPhoto(await publicInvoicePairs(token), id);
  if (!img) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new NextResponse(img.body as unknown as BodyInit, {
    headers: { "content-type": img.contentType, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300", "content-security-policy": "default-src 'none'; sandbox" },
  });
}

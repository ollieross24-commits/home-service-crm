import { NextResponse } from "next/server";
import { publicEstimateId } from "@/server/domain/estimates";
import { publicMockupImage } from "@/server/domain/lighting/mockups";

/** The lights mockup on a customer's online quote: reachable only through that quote's link. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const estimateId = await publicEstimateId(token);
  const img = estimateId ? await publicMockupImage(estimateId, id) : null;
  if (!img) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new NextResponse(img.body as unknown as BodyInit, {
    headers: { "content-type": img.contentType, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300", "content-security-policy": "default-src 'none'; sandbox" },
  });
}

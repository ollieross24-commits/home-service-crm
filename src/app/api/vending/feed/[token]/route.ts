import { NextResponse } from "next/server";
import { feedPayload, orgForFeedToken, recordCardSale } from "@/server/domain/vending/card-feed";
import { rateLimit } from "@/server/security/rate-limit";

/**
 * Live card sales from any reader platform. POST one sale or an array of up to 100:
 *   { "reader": "NX-1234567", "amount_cents": 275, "id": "txn_789", "at": "2026-12-02T14:03:00Z" }
 * Use "machine": "VM-0003" instead of "reader" if the platform can't send the device ID.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const orgId = await orgForFeedToken(token);
  if (!orgId) return NextResponse.json({ ok: false, message: "Unknown feed URL" }, { status: 404 });
  if (!(await rateLimit(`vending-feed:${orgId}`, 600, 60))) return NextResponse.json({ ok: false, message: "Too many requests" }, { status: 429 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Send JSON" }, { status: 400 });
  }
  const list = Array.isArray(body) ? body : [body];
  if (list.length === 0 || list.length > 100) return NextResponse.json({ ok: false, message: "Send 1 to 100 sales" }, { status: 400 });
  const results = [];
  for (const raw of list) {
    const p = feedPayload.safeParse(raw);
    if (!p.success) {
      results.push({ ok: false, error: p.error.issues[0]?.message ?? "Invalid sale" });
      continue;
    }
    const v = p.data;
    if (!v.reader && !v.machine) {
      results.push({ id: v.id, ok: false, error: "Send reader or machine" });
      continue;
    }
    const r = await recordCardSale({ organizationId: orgId, source: "card_feed", externalRef: v.id, readerId: v.reader ?? null, machineCode: v.machine ?? null, amountCents: v.amount_cents, feeCents: v.fee_cents ?? 0, at: v.at ? new Date(v.at) : new Date() });
    results.push({ id: v.id, ok: r !== "unknown_reader", result: r });
  }
  const anyBad = results.some((r) => !r.ok);
  return NextResponse.json({ ok: !anyBad, results }, { status: anyBad && results.length === 1 ? 422 : 200 });
}

import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { exportLeadsCsv } from "@/server/domain/leads";

export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(actor, "leads.export")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const u = new URL(req.url);
  const range = Number(u.searchParams.get("range"));
  const csv = await exportLeadsCsv(actor, {
    q: u.searchParams.get("q") || undefined,
    sourceId: u.searchParams.get("source") || undefined,
    ownerId: u.searchParams.get("owner") || undefined,
    from: range ? new Date(Date.now() - range * 86400_000) : undefined,
  });
  return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"` } });
}

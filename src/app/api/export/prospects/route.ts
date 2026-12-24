import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { DomainError } from "@/server/domain/_core/errors";
import { exportProspects } from "@/server/domain/outbound";
import { rulesFromParam } from "@/lib/outbound-filters";

export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(actor, "leads.export")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const q = new URL(req.url).searchParams;
  try {
    const csv = await exportProspects(actor, { q: q.get("q") || undefined, stage: q.get("stage") || undefined, listId: q.get("list") || undefined, rules: rulesFromParam(q.get("f") ?? undefined) });
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="prospects-${new Date().toISOString().slice(0, 10)}.csv"` } });
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") return NextResponse.json({ error: "not found" }, { status: 404 });
    throw e;
  }
}

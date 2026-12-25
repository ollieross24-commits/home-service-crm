import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { REPORTS, runReport } from "@/server/domain/reports";
import { resolveRange } from "@/lib/ranges";
import { noteExport } from "@/server/domain/history/exports";
import { toCsv } from "@/lib/csv";

export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(actor, "reports.export")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const u = new URL(req.url);
  const key = u.searchParams.get("name") ?? "";
  if (!REPORTS[key]) return NextResponse.json({ error: "unknown report" }, { status: 404 });
  const range = resolveRange(u.searchParams.get("range") ?? undefined, actor.timezone);
  const t = await runReport(actor, key, range, actor.timezone).catch(() => null);
  if (!t) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await noteExport(actor, "report", t.rows.length, `${t.title}, ${range.label}`);
  const file = `${key}-${range.from}-to-${range.to}`;
  if (u.searchParams.get("format") === "json") {
    return NextResponse.json({ report: t.title, from: range.from, to: range.to, currency: actor.currency, moneyUnit: "cents", rows: t.rows }, { headers: { "content-disposition": `attachment; filename="${file}.json"` } });
  }
  const csv = toCsv([t.columns.map((c) => c.label), ...t.rows.map((r) => t.columns.map((c) => (c.money ? (Number(r[c.key]) / 100).toFixed(2) : r[c.key])))]);
  return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${file}.csv"` } });
}

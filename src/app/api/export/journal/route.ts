import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { journal } from "@/server/domain/accounting";
import { noteExport } from "@/server/domain/history/exports";
import { toCsv } from "@/lib/csv";

/** General journal export for an accountant. */
export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(actor, "accounting.view") || !can(actor, "reports.export")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const u = new URL(req.url);
  const from = u.searchParams.get("from") ?? "1900-01-01";
  const to = u.searchParams.get("to") ?? "2999-12-31";
  if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) return NextResponse.json({ error: "bad dates" }, { status: 400 });
  const rows = await journal(actor, from, to, 100000);
  await noteExport(actor, "journal", rows.length, from > "1900-01-01" || to < "2999-12-31" ? `${from} to ${to}` : null);
  const csv = toCsv([["Date", "Entry", "Memo", "Account code", "Account", "Debit", "Credit"], ...rows.flatMap((e) => e.lines.map((l) => [e.entry_date, e.id, e.memo, l.code, l.name, l.debit ? (l.debit / 100).toFixed(2) : "", l.credit ? (l.credit / 100).toFixed(2) : ""]))]);
  return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="journal-${from}-to-${to}.csv"` } });
}

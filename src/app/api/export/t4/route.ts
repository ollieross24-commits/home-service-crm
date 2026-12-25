import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { t4Summary } from "@/server/domain/payroll";
import { noteExport } from "@/server/domain/history/exports";
import { toCsv } from "@/lib/csv";

export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(actor, "payroll.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const year = Number(new URL(req.url).searchParams.get("year")) || new Date().getFullYear();
  const rows = await t4Summary(actor, year);
  await noteExport(actor, "t4", rows.length, String(year));
  const d = (c: number) => (c / 100).toFixed(2);
  const csv = toCsv([
    ["Employee", "Province", "SIN (last 3)", "Box 14 Employment income", "Box 16 CPP", "Box 16A CPP2", "Box 18 EI", "Box 22 Income tax", "Box 24 EI insurable", "Box 26 CPP pensionable"],
    ...rows.map((r) => [r.name, r.province, r.sinLast3 ?? "", d(r.box14), d(r.box16), d(r.box16A), d(r.box18), d(r.box22), d(r.box24), d(r.box26)]),
  ]);
  return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="t4-totals-${year}.csv"` } });
}

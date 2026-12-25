import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listCustomers } from "@/server/domain/customers";
import { noteExport } from "@/server/domain/history/exports";
import { toCsv } from "@/lib/csv";

export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(actor, "customers.export")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const u = new URL(req.url);
  const rows: Awaited<ReturnType<typeof listCustomers>>["rows"] = [];
  for (let page = 1; ; page++) {
    const r = await listCustomers(actor, { q: u.searchParams.get("q") || undefined, tag: u.searchParams.get("tag") || undefined, status: (u.searchParams.get("status") as "active") || "active", page, pageSize: 200 });
    rows.push(...r.rows);
    if (rows.length >= r.total || r.rows.length === 0) break;
  }
  await noteExport(actor, "customers", rows.length);
  const csv = toCsv([
    ["Name", "Company", "Type", "Email", "Phone", "Address", "Tags", "Source", "Jobs", "Lifetime revenue", "Last service", "Created"],
    ...rows.map((c) => [c.displayName, c.companyName, c.type, c.email, c.phone, c.address, c.tags.join("; "), c.sourceName, c.jobCount, (c.lifetimeRevenueCents / 100).toFixed(2), c.lastServiceAt, c.createdAt]),
  ]);
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}

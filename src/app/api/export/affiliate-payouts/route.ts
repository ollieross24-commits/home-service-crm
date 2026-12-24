import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { DomainError } from "@/server/domain/_core/errors";
import { exportPayouts } from "@/server/domain/affiliates";

/** Payouts to affiliates, for the agency's books. */
export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return new NextResponse(await exportPayouts(actor), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="affiliate-payouts-${new Date().toISOString().slice(0, 10)}.csv"` } });
  } catch (e) {
    if (e instanceof DomainError) return NextResponse.json({ error: "not found" }, { status: 404 });
    throw e;
  }
}

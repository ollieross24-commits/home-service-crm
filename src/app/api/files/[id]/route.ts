import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { disposition } from "@/lib/shared-files";
import { readFileForActor } from "@/server/domain/files";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const f = await readFileForActor(actor, id);
  if (!f) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new NextResponse(f.body as unknown as BodyInit, {
    headers: {
      "content-type": f.meta.contentType,
      "content-disposition": disposition(f.meta.filename, true),
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=3600",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

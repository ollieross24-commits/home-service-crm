import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { uploadFile, MAX_UPLOAD_BYTES, type UploadKind } from "@/server/domain/files";
import { toResult } from "@/server/domain/_core/command";
import { rateLimit } from "@/server/security/rate-limit";

const KINDS: UploadKind[] = ["photo_before", "photo_after", "photo", "receipt", "document"];

export async function POST(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!(await rateLimit(`upload:${actor.userId}`, 60, 60))) return NextResponse.json({ error: "Too many uploads. Wait a minute." }, { status: 429 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES + 100_000) return NextResponse.json({ error: "Files can be up to 10 MB." }, { status: 413 });
  const form = await req.formData();
  const file = form.get("file");
  const kind = String(form.get("kind") ?? "document") as UploadKind;
  if (!(file instanceof File)) return NextResponse.json({ error: "No file" }, { status: 400 });
  if (!KINDS.includes(kind)) return NextResponse.json({ error: "Bad kind" }, { status: 400 });
  try {
    const res = await uploadFile(actor, {
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      kind,
      entityType: (form.get("entityType") as string) || null,
      entityId: (form.get("entityId") as string) || null,
      caption: (form.get("caption") as string) || null,
    });
    return NextResponse.json(res);
  } catch (e) {
    const r = toResult(e);
    return NextResponse.json({ error: r.ok ? "Upload failed" : r.error.message }, { status: r.ok ? 500 : r.error.code === "FORBIDDEN" ? 403 : 400 });
  }
}

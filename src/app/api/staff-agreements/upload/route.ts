import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { toResult } from "@/server/domain/_core/command";
import { uploadStaffAgreement } from "@/server/domain/staff-agreements";
import { rateLimit } from "@/server/security/rate-limit";

/** Upload the business's own PDF (a contract or onboarding form) for one employee to sign. Needs permission to manage the team. */
export async function POST(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!(await rateLimit(`staff-upload:${actor.userId}`, 30, 60))) return NextResponse.json({ error: "Too many uploads. Wait a minute." }, { status: 429 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 4_400_000) return NextResponse.json({ error: "PDFs can be up to 4 MB. Try compressing it." }, { status: 413 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a PDF." }, { status: 400 });
  try {
    const res = await uploadStaffAgreement(actor, {
      userId: String(form.get("userId") ?? ""),
      title: String(form.get("title") ?? "").trim() || file.name.replace(/\.pdf$/i, ""),
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      isMinor: form.get("isMinor") === "true",
      guardianName: String(form.get("guardianName") ?? ""),
      guardianEmail: String(form.get("guardianEmail") ?? ""),
    });
    if (!res.ok) return NextResponse.json({ error: res.error.message }, { status: res.error.code === "FORBIDDEN" ? 403 : 400 });
    return NextResponse.json({ ok: true, ...res.data });
  } catch (e) {
    const r = toResult(e);
    return NextResponse.json({ error: r.ok ? "Upload failed" : r.error.message }, { status: r.ok ? 500 : 400 });
  }
}

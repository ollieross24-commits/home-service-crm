import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getActor } from "@/server/auth/context";
import { toResult } from "@/server/domain/_core/command";
import { saveOnboardingAgreement } from "@/server/domain/team/onboarding-files";
import { rateLimit } from "@/server/security/rate-limit";

/** Create or edit an onboarding agreement, with the business's own PDF if one is attached. Needs permission to manage the team. */
export async function POST(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!(await rateLimit(`onboarding-upload:${actor.userId}`, 30, 60))) return NextResponse.json({ error: "Too many uploads. Wait a minute." }, { status: 429 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 4_400_000) return NextResponse.json({ error: "PDFs can be up to 4 MB. Try compressing it." }, { status: 413 });
  const form = await req.formData();
  const file = form.get("file");
  const hasFile = file instanceof File && file.size > 0;
  try {
    const res = await saveOnboardingAgreement(actor, {
      id: String(form.get("id") ?? "") || undefined,
      title: String(form.get("title") ?? ""),
      body: String(form.get("body") ?? "").trim() || undefined,
      required: form.get("required") === "true",
      file: hasFile ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null,
      removeFile: form.get("removeFile") === "true",
      assignedUserIds: form.get("assigned") ? (JSON.parse(String(form.get("assigned"))) as string[]) : null,
    });
    if (!res.ok) return NextResponse.json({ error: res.error.message }, { status: res.error.code === "FORBIDDEN" ? 403 : 400 });
    revalidatePath("/team");
    revalidatePath("/onboarding");
    return NextResponse.json({ ok: true, id: res.data.id });
  } catch (e) {
    const r = toResult(e);
    return NextResponse.json({ error: r.ok ? "Couldn't save it" : r.error.message }, { status: r.ok ? 500 : 400 });
  }
}

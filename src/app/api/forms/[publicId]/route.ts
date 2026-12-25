import { NextResponse } from "next/server";
import { getPublicForm, submitForm, type FormPhoto } from "@/server/domain/forms";

// Speed-to-lead and missed-call texts wait out their delay inside this request (Next `after`), so the function must be allowed to live that long.
export const maxDuration = 300;

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };

/** The form's questions and look, for the embed script that draws it on the customer's own website. */
export async function GET(_: Request, { params }: { params: Promise<{ publicId: string }> }) {
  const f = await getPublicForm((await params).publicId);
  if (!f) return NextResponse.json({ ok: false, message: "This form isn't accepting responses." }, { status: 404, headers: CORS });
  const s = f.settings;
  return NextResponse.json(
    {
      ok: true,
      title: s.title || null,
      intro: s.intro || null,
      submitLabel: s.submitLabel || "Send",
      askConsent: !!s.askConsent,
      orgName: f.orgName,
      offer: s.kind === "landing" && s.offer ? { ...s.offer, phone: s.offer.showPhone ? f.orgPhone : null } : null,
      design: { theme: s.theme, corners: s.corners, font: s.font, fieldStyle: s.fieldStyle, accentColor: s.accentColor, background: s.background, textColor: s.textColor, card: s.card, button: s.button, density: s.density, textSize: s.textSize },
      fields: f.fields.map((x) => ({ id: x.id, label: x.label, type: x.type, required: x.required, options: x.options ?? [], placeholder: x.placeholder ?? "" })),
    },
    { headers: { ...CORS, "Cache-Control": "public, max-age=60" } },
  );
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * Website form submissions. Accepts JSON (fetch from any site) or a normal HTML form post
 * (application/x-www-form-urlencoded or multipart). Normal posts are redirected to the form's thank-you page.
 */
export async function POST(req: Request, { params }: { params: Promise<{ publicId: string }> }) {
  const { publicId } = await params;
  const type = req.headers.get("content-type") ?? "";
  const isJson = type.includes("application/json");
  let data: Record<string, unknown> = {};
  const photos: FormPhoto[] = [];
  try {
    if (isJson) data = (await req.json()) as Record<string, unknown>;
    else {
      const fd = await req.formData();
      for (const k of new Set(fd.keys())) {
        const name = k.replace(/\[\]$/, "");
        const values = fd.getAll(k);
        for (const v of values) if (typeof v !== "string" && v.size > 0 && photos.length < 12) photos.push({ fieldId: name, name: v.name, bytes: new Uint8Array(await v.arrayBuffer()) });
        const all = values.filter((v) => typeof v === "string") as string[];
        if (all.length) data[name] = all.length > 1 || k.endsWith("[]") ? all : all[0];
      }
    }
  } catch {
    return NextResponse.json({ ok: false, message: "Couldn't read the form." }, { status: 400, headers: CORS });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip");
  const r = await submitForm(publicId, data, { ip, pageUrl: typeof data._page === "string" ? data._page : req.headers.get("referer"), referrer: req.headers.get("referer") }, photos);
  if (!isJson && !req.headers.get("accept")?.includes("application/json")) {
    const base = new URL(req.url).origin;
    const target = r.ok ? (r.data.redirectUrl ?? `${base}/f/${publicId}?sent=1`) : `${base}/f/${publicId}?error=${encodeURIComponent(r.error.message)}`;
    return NextResponse.redirect(target, { status: 303, headers: CORS });
  }
  return r.ok
    ? NextResponse.json({ ok: true, message: r.data.successMessage, redirectUrl: r.data.redirectUrl }, { headers: CORS })
    : NextResponse.json({ ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors }, { status: r.error.code === "NOT_FOUND" ? 404 : r.error.code === "PRECONDITION" ? 429 : 422, headers: CORS });
}

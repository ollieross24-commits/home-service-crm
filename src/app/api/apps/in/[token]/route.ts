import { appIn } from "@/server/domain/outbound/apps";

const MAX = 100_000;

/** Where another app sends a person in. The address itself is the key, so it takes JSON or a plain form post from anywhere. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return Response.json({ error: "Send one person at a time." }, { status: 413 });
  const r = await appIn((await params).token, async () => {
    const text = await req.text();
    if (text.length > MAX) return null;
    return (req.headers.get("content-type") ?? "").includes("x-www-form-urlencoded") ? Object.fromEntries(new URLSearchParams(text)) : JSON.parse(text);
  });
  return r.ok ? Response.json({ ok: true }) : Response.json({ error: r.error }, { status: r.status });
}

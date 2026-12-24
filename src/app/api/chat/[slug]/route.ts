import { NextResponse } from "next/server";
import { publicChat, startChat, visitorReads, visitorWrites } from "@/server/domain/webchat";
import { DomainError } from "@/server/domain/_core/errors";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

/**
 * The website chat. GET is what the bubble needs and may be read from any site. POST is only for our own chat window
 * (it runs in a frame on this address), so it sends no cross-site headers.
 */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const c = await publicChat((await params).slug);
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (!c) return NextResponse.json({ ok: false }, { status: 404, headers: { ...cors, "Cache-Control": "public, max-age=60" } });
  return NextResponse.json({ ok: true, title: c.title, name: c.name, color: c.color, ink: c.ink, side: c.side }, { headers: { ...cors, "Cache-Control": "public, max-age=60" } });
}

const MAX_BYTES = 12_000;

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  const ip = await clientIp();
  if (!(await rateLimit(`chat:ip:${ip ?? "none"}`, 300, 60))) return reply({ ok: false, message: "Too many tries. Wait a minute." }, 429);
  let v: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > MAX_BYTES) return reply({ ok: false, message: "That message is too long." }, 413);
    v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
  } catch {
    return reply({ ok: false, message: "That didn't come through. Try again." }, 400);
  }
  try {
    if (v.do === "read") {
      const lines = await visitorReads(v.key, v.here === true);
      return lines ? reply({ ok: true, lines }) : reply({ ok: false, gone: true }, 404);
    }
    if (v.do === "say") return reply({ ok: true, line: await visitorWrites(v.key, v.body) });
    if (v.do === "start") {
      // Only a robot fills in the hidden box.
      if (v.site) return reply({ ok: false, message: "That didn't come through. Try again." }, 400);
      return reply({ ok: true, ...(await startChat((await params).slug, v, ip)) });
    }
    return reply({ ok: false }, 400);
  } catch (e) {
    if (e instanceof DomainError) return reply({ ok: false, message: e.message, fieldErrors: e.fieldErrors }, e.code === "NOT_FOUND" ? 404 : e.code === "PRECONDITION" ? 429 : 422);
    console.error("chat failed", e);
    return reply({ ok: false, message: "Something went wrong. Try again." }, 500);
  }
}

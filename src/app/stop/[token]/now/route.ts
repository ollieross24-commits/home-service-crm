import { stopEmails } from "@/server/domain/outbound/messages";

/** The "Unsubscribe" button that mail apps show (RFC 8058). They send a POST with no page in between. */
export async function POST(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const ok = await stopEmails((await params).token);
  return new Response(ok ? "Done" : "Not found", { status: ok ? 200 : 404 });
}

/** A person opening the same address gets the page with the button. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  return Response.redirect(new URL(`/stop/${encodeURIComponent((await params).token)}`, req.url), 302);
}

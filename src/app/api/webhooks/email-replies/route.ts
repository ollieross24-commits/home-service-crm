import { readReplyEvent, type ReplyEvent } from "@/server/integrations/email/replies";
import { takeReply } from "@/server/domain/outbound/replies";

// Resend says an email arrived. The raw body is needed to check the signature.
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 300_000) return Response.json({ error: "Too big" }, { status: 413 });
  let ev: ReplyEvent | "ignored" | null;
  try {
    ev = await readReplyEvent(raw, req.headers);
  } catch {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!ev) return Response.json({ error: "Email replies are not set up" }, { status: 503 });
  if (ev === "ignored") return Response.json({ received: true });
  try {
    return Response.json({ received: true, result: await takeReply(ev) });
  } catch (e) {
    // Resend tries again later.
    console.error("email reply failed", e);
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }
}

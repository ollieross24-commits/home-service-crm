import { readHookEvent, type HookEvent } from "@/server/integrations/email/hook";
import { takeEmailProblem } from "@/server/domain/email-problems";
import { takeReply } from "@/server/domain/outbound/replies";

// Resend says that an email arrived, came back or was marked as spam. The raw body is needed to check the signature.
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 300_000) return Response.json({ error: "Too big" }, { status: 413 });
  let ev: HookEvent | null;
  try {
    ev = await readHookEvent(raw, req.headers);
  } catch {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!ev) return Response.json({ error: "Resend is not connected" }, { status: 503 });
  if (ev === "ignored") return Response.json({ received: true });
  try {
    return Response.json({ received: true, result: "reply" in ev ? await takeReply(ev.reply) : await takeEmailProblem(ev.problem) });
  } catch (e) {
    // Resend tries again later.
    console.error("email notice failed", e);
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }
}

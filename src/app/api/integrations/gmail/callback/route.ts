import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { finishGmailConnect } from "@/server/integrations/email/gmail-oauth";
import { appUrl } from "@/lib/app-url";

const COOKIE = "squall_gmail_state";

/** Google sends the owner back here after they allow Squall to send email. */
export async function GET(req: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(`${appUrl()}/settings/integrations?${q}`);
    res.cookies.delete({ name: COOKIE, path: "/api/integrations/gmail" });
    return res;
  };
  const u = new URL(req.url);
  if (u.searchParams.get("error")) return back("gmail=cancelled");
  const actor = await getActor();
  if (!actor?.userId) return NextResponse.redirect(`${appUrl()}/sign-in`);
  const [nonce, orgId, userId] = (req.cookies.get(COOKIE)?.value ?? "").split(".");
  const state = u.searchParams.get("state") ?? "";
  const code = u.searchParams.get("code");
  const same = nonce && state.length === nonce.length && timingSafeEqual(Buffer.from(state), Buffer.from(nonce));
  if (!same || !code || orgId !== actor.organizationId || userId !== actor.userId) return back("gmail=expired");
  if (!(can(actor, "settings.integrations") || can(actor, "settings.manage"))) return back("gmail=forbidden");
  try {
    const email = await finishGmailConnect(actor.organizationId, actor.userId!, code);
    return back(`gmail=connected&as=${encodeURIComponent(email)}`);
  } catch (e) {
    console.error("gmail connect failed", e);
    return back(`gmail=failed&why=${encodeURIComponent(e instanceof Error ? e.message : "Something went wrong")}`);
  }
}

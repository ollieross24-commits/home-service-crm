import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getActor } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { gmailAuthUrl, gmailOAuthConfigured } from "@/server/integrations/email/gmail-oauth";
import { appUrl } from "@/lib/app-url";


/** Sends the owner to Google to let Squall send email from their Gmail. */
export async function GET() {
  const actor = await getActor();
  if (!actor?.userId) return NextResponse.redirect(`${appUrl()}/sign-in`);
  if (!(can(actor, "settings.integrations") || can(actor, "settings.manage"))) return NextResponse.redirect(`${appUrl()}/settings/integrations?gmail=forbidden`);
  if (!gmailOAuthConfigured()) return NextResponse.redirect(`${appUrl()}/settings/integrations?gmail=off`);
  // The state ties Google's answer to this person and business, and stops anyone else's sign-in landing here.
  const nonce = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(gmailAuthUrl(nonce, actor.userEmail ?? undefined));
  res.cookies.set("squall_gmail_state", `${nonce}.${actor.organizationId}.${actor.userId}`, { httpOnly: true, secure: appUrl().startsWith("https"), sameSite: "lax", path: "/api/integrations/gmail", maxAge: 600 });
  return res;
}

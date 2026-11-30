import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/server/auth/context";
import { getInvitationByToken } from "@/server/domain/team";
import { Alert } from "@/components/ui/misc";
import { InviteForms } from "./invite-forms";

export const metadata: Metadata = { title: "Accept invitation" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await getInvitationByToken(token);
  if (!inv || inv.state !== "valid") {
    const msg = !inv ? "This invitation link isn't valid." : inv.state === "accepted" ? "This invitation was already used." : inv.state === "revoked" ? "This invitation was cancelled." : "This invitation has expired.";
    return (
      <div className="space-y-4">
        <Alert tone="danger" title={msg}>Ask the person who invited you to send a new one.</Alert>
        <Link href="/login" className="text-[13px] text-primary hover:underline">
          Go to sign in
        </Link>
      </div>
    );
  }
  const session = await getSession();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-semibold">Join {inv.organizationName}</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          You&apos;ve been invited as <strong className="text-foreground">{inv.roleName}</strong>.
        </p>
      </div>
      <InviteForms
        token={token}
        email={inv.email}
        defaultName={inv.name ?? ""}
        signedInAs={session ? session.user.email : null}
      />
    </div>
  );
}

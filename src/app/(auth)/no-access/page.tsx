import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { SignOutButton } from "./sign-out";

export default async function NoAccessPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  return (
    <div className="space-y-4 text-center">
      <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-danger-soft text-danger">
        <ShieldOff className="size-5" />
      </div>
      <h1 className="text-[18px] font-semibold">{reason === "permission" ? "You don't have access to that page" : "Your account isn't active"}</h1>
      <p className="text-[13.5px] text-muted-foreground">
        {reason === "permission"
          ? "Ask an owner or admin if you need access."
          : "Your access to this business has been turned off, or you haven't been invited yet. Ask the owner for an invitation."}
      </p>
      <div className="flex justify-center gap-2">
        {reason === "permission" && (
          <Link href="/dashboard" className="text-[13.5px] text-primary hover:underline">
            Go to dashboard
          </Link>
        )}
        {reason !== "permission" && <SignOutButton />}
      </div>
    </div>
  );
}

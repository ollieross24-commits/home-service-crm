import type { Metadata } from "next";
import Link from "next/link";
import { Link2Off } from "lucide-react";

export const metadata: Metadata = { title: "Page not found" };

/**
 * Any address Squall doesn't have, and any customer link (estimate, invoice, client hub, form) that no longer works.
 * Customers of a business land here as often as Squall users, so it doesn't assume an account. Kept to plain links:
 * Next sends this file with every page.
 */
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-10 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
        <Link2Off className="size-5" aria-hidden />
      </div>
      <h1 className="text-[20px] font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 max-w-sm text-[14px] text-muted-foreground">
        The link may be mistyped, or it may have expired. If a business sent it to you, ask them for a new one.
      </p>
      <p className="mt-8 text-[13px] text-muted-foreground">
        Have a Squall account?{" "}
        <Link href="/" className="font-medium text-primary hover:underline">
          Open Squall
        </Link>
      </p>
    </div>
  );
}

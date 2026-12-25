"use client";
import Link from "next/link";
import { useEffect } from "react";
import { CloudOff } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

/** Shown inside the app's own frame when a page fails, so the menu stays and people can carry on. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-2 py-16 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
        <CloudOff className="size-5" aria-hidden />
      </div>
      <h1 className="text-page font-semibold tracking-tight">This page didn&apos;t load</h1>
      <p className="mt-2 text-body text-muted-foreground">What you saved before is still there. Try again, and if it keeps happening, check your connection.</p>
      <div className="mt-6 flex gap-2">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/dashboard" className={buttonVariants({ variant: "secondary" })}>
          Go to dashboard
        </Link>
      </div>
    </div>
  );
}

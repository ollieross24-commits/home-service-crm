"use client";
import { useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Calls a server action that redirects to Stripe; shows the reason if it can't. */
export function RedirectButton({ action, children, variant = "primary" }: { action: () => Promise<{ ok: false; message: string } | undefined>; children: ReactNode; variant?: "primary" | "secondary" }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant={variant}
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await action();
          if (r && !r.ok) toast.error(r.message);
        })
      }
    >
      {children}
    </Button>
  );
}

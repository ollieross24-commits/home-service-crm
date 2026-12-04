"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmJobAction } from "./actions";

export function ConfirmBooking({ token, hasTerms }: { token: string; hasTerms: boolean }) {
  const [agree, setAgree] = useState(!hasTerms);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      {hasTerms && (
        <label className="flex items-start gap-2.5 text-[14px]">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-5 accent-[var(--color-primary)]" />
          <span>I&apos;ve read and agree to the terms above.</span>
        </label>
      )}
      <Button
        className="w-full"
        size="lg"
        disabled={!agree}
        loading={pending}
        onClick={() =>
          start(async () => {
            const r = await confirmJobAction(token);
            if (r.ok) toast.success("Booking confirmed. See you then!");
            else toast.error(r.message);
          })
        }
      >
        Confirm booking
      </Button>
    </div>
  );
}

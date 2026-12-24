"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const TRIES = 20;

/** Stripe tells us about a payment a moment after it sends the buyer back, so the page looks again by itself for a while. */
export function StillChecking({ email }: { email: string | null }) {
  const router = useRouter();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (n >= TRIES) return;
    const t = setTimeout(() => {
      router.refresh();
      setN(n + 1);
    }, n < 8 ? 2000 : 5000);
    return () => clearTimeout(t);
  }, [n, router]);
  return (
    <p role="status" className="mt-4 max-w-[56ch] text-[17.5px] leading-relaxed text-muted-foreground">
      {n < TRIES ? "This page changes by itself as soon as your payment is in. It takes a few seconds." : `It's taking longer than it should. If you paid, your receipt comes by email and you don't have to pay again.${email ? ` Questions? Write to ${email}.` : ""}`}
    </p>
  );
}

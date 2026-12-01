"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { unsubscribeAction } from "./actions";

export function UnsubscribeButton({ token, what }: { token: string; what: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button size="lg" loading={pending} onClick={() => start(async () => void (await unsubscribeAction(token), router.refresh()))}>
      Unsubscribe from {what}
    </Button>
  );
}

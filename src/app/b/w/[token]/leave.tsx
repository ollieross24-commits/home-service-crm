"use client";
import { Button } from "@/components/ui/button";
import { useRun } from "@/lib/use-run";
import { leaveWaitlistAction } from "../../actions";

/** A button and never just the link, because mail programs open links by themselves to check them. */
export function Leave({ token }: { token: string }) {
  const { pending, run } = useRun();
  return (
    <Button size="lg" variant="ghost" loading={pending} onClick={() => run(() => leaveWaitlistAction(token))}>
      Take me off the list
    </Button>
  );
}

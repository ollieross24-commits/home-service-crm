"use client";
import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createFormAction, createLandingAction } from "./actions";

export function NewFormButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await createFormAction();
          if (r && !r.ok) toast.error(r.message);
        })
      }
    >
      <Plus /> New form
    </Button>
  );
}

/** Both ways to make an ad landing page. */
export function NewLandingButtons() {
  const [pending, start] = useTransition();
  const [by, setBy] = useState<"squall" | "ai" | null>(null);
  const make = (who: "squall" | "ai") => {
    setBy(who);
    start(async () => {
      const r = await createLandingAction(who);
      if (r && !r.ok) toast.error(r.message);
    });
  };
  return (
    <>
      <Button size="sm" variant="secondary" loading={pending && by === "ai"} disabled={pending} onClick={() => make("ai")}>
        Let my AI design one
      </Button>
      <Button size="sm" loading={pending && by === "squall"} disabled={pending} onClick={() => make("squall")}>
        <Plus /> New landing page
      </Button>
    </>
  );
}

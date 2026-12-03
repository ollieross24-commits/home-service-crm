"use client";
import { useTransition } from "react";
import { toast } from "sonner";
import { hideFirstWeekAction } from "./actions";

export function HideFirstWeek() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await hideFirstWeekAction();
          if (!r.ok) toast.error(r.message);
        })
      }
      className="shrink-0 rounded-md px-2 py-1 text-[13px] text-muted-foreground hover:bg-surface-2 hover:text-foreground disabled:opacity-50"
    >
      Hide
    </button>
  );
}

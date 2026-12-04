"use client";
import { useTransition, type ComponentProps } from "react";
import { toast } from "sonner";
import type { ActionState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";

/** A button that runs a server action and toasts its result. `confirm` asks first, for things that can't be undone. */
export function RunButton({
  run,
  confirm,
  onDone,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick"> & { run: () => Promise<ActionState>; confirm?: string; onDone?: (s: ActionState) => void }) {
  const [pending, start] = useTransition();
  return (
    <Button
      {...props}
      type="button"
      loading={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const s = await run();
          if (!s) return;
          if (s.ok) toast.success(s.message ?? "Done");
          else toast.error(s.message ?? "Something went wrong");
          onDone?.(s);
        });
      }}
    />
  );
}

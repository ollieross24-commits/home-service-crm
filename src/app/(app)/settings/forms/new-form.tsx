"use client";
import { useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createFormAction } from "./actions";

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

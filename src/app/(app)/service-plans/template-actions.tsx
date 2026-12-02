"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { archiveTemplateAction } from "./actions";

export function ArchiveTemplateButton({
  id,
  name,
}: {
  id: string;
  name: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={`Remove ${name}`}
      loading={pending}
      onClick={() =>
        confirm(
          `Remove the ${name} template? Plans already started from it don't change.`,
        ) &&
        start(async () => {
          const r = await archiveTemplateAction(id);
          if (r.ok) toast.success("Template removed");
          else toast.error(r.message ?? "Couldn't remove it");
          router.refresh();
        })
      }
    >
      <Trash2 />
    </Button>
  );
}

"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { textDocumentAction } from "@/app/(app)/inbox/doc-actions";

/** "Text" button for estimates, invoices and plans. Shows the honest result; links to the conversation. */
export function TextDocButton({ kind, id, label = "Text" }: { kind: "estimate" | "invoice" | "invoice_reminder" | "plan"; id: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="secondary"
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await textDocumentAction(kind, id);
          const link = r.conversationId ? { label: "Open", onClick: () => router.push(`/inbox/${r.conversationId}`) } : undefined;
          if (r.ok) toast.success(r.message, { action: link });
          else toast.error(r.message, { action: link, duration: 8000 });
          router.refresh();
        })
      }
    >
      <MessageSquare /> {label}
    </Button>
  );
}

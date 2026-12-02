"use client";
import { useState, useTransition } from "react";
import { Check, Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { customerHubLinkAction } from "../actions";

/** Copies the customer's private hub link (quotes, invoices, plans, visits) to paste in a text or email. */
export function HubLinkButton({ customerId }: { customerId: string }) {
  const [pending, start] = useTransition();
  const [url, setUrl] = useState<string | null>(null);
  const copy = () =>
    start(async () => {
      const r = await customerHubLinkAction(customerId);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      setUrl(r.url);
      try {
        await navigator.clipboard.writeText(r.url);
        toast.success("Client hub link copied", { description: "Paste it in a text or email. It shows their quotes, invoices, plans and visits." });
      } catch {
        toast.message("Client hub link", { description: r.url });
      }
    });
  return (
    <Button variant="secondary" size="sm" onClick={copy} loading={pending} data-hub-url={url ?? undefined}>
      {url ? <Check /> : <Link2 />} Client hub link
    </Button>
  );
}

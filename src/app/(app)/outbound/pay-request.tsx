"use client";
import { MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { copyText } from "@/lib/copy-text";
import { useRun } from "@/lib/use-run";
import { cancelPayRequestAction, sendPayRequestAction } from "./pay-actions";

export type RequestLite = { id: string; what: string; total: string; status: string; url: string; /** When it was asked, opened or paid, already written out. */ when: string; orderId: string | null };

const STATES: Record<string, { label: string; tone: "info" | "success" | "neutral" }> = { open: { label: "Waiting", tone: "info" }, paid: { label: "Paid", tone: "success" }, canceled: { label: "Canceled", tone: "neutral" } };
export function RequestBadge({ status }: { status: string }) {
  const s = STATES[status] ?? STATES.open;
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** What can still be done with a request nobody paid yet. */
export function RequestMenu({ r, onSend }: { r: RequestLite; onSend?: () => void }) {
  const { pending, run } = useRun();
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="ghost" size="icon" disabled={pending} aria-label={`More for ${r.what}`}>
          <MoreHorizontal />
        </Button>
      </DropdownTrigger>
      <DropdownContent>
        {onSend && <DropdownItem onSelect={onSend}>Send the link</DropdownItem>}
        <DropdownItem onSelect={() => { void copyText(r.url, "Link"); run(() => sendPayRequestAction(r.id, null)); }}>Copy the link</DropdownItem>
        <DropdownItem onSelect={() => window.open(r.url, "_blank", "noopener")}>See their page</DropdownItem>
        <DropdownItem onSelect={() => { if (confirm(`Cancel the request for ${r.total}? The link stops working.`)) run(() => cancelPayRequestAction(r.id)); }}>
          Cancel it
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}

import type { Metadata } from "next";
import { MessageSquare } from "lucide-react";
import { requirePagePermission } from "@/server/auth/context";
import type { ConversationFilter } from "@/server/domain/inbox";
import { EmptyState } from "@/components/ui/misc";
import { InboxShell } from "./shell";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string }> }) {
  const actor = await requirePagePermission("inbox.view");
  const sp = await searchParams;
  const filter = (["open", "unread", "mine", "closed", "all"].includes(sp.filter ?? "") ? sp.filter : "open") as ConversationFilter;
  return (
    <InboxShell actor={actor} filter={filter} q={sp.q}>
      <div className="flex flex-1 items-center justify-center">
        <EmptyState icon={<MessageSquare />} title="Pick a conversation" description="Texts and website chats show up here as they arrive." />
      </div>
    </InboxShell>
  );
}

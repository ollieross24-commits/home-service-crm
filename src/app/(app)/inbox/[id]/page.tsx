import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getConversation, listTemplates, type ConversationFilter } from "@/server/domain/inbox";
import { assignableMembers } from "@/server/domain/jobs";
import { formatPhone } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { aiReady } from "@/server/domain/ai";
import { InboxShell } from "../shell";
import { Thread } from "./thread";

export const metadata: Metadata = { title: "Conversation" };

export default async function ConversationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ filter?: string; q?: string }> }) {
  const actor = await requirePagePermission("inbox.view");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const conv = await getConversation(actor, id).catch(() => null);
  if (!conv) notFound();
  const [templates, members] = await Promise.all([listTemplates(actor), can(actor, "inbox.send") ? assignableMembers(actor) : Promise.resolve([])]);
  const filter = (["open", "unread", "mine", "closed", "all"].includes(sp.filter ?? "") ? sp.filter : "open") as ConversationFilter;
  const tz = actor.timezone;
  return (
    <InboxShell actor={actor} activeId={id} filter={filter} q={sp.q}>
      <Thread
        key={id}
        conv={{
          id: conv.c.id,
          name: conv.customer?.displayName ?? conv.c.contactName ?? conv.prospect?.company ?? formatPhone(conv.c.contactPhone),
          phone: formatPhone(conv.c.contactPhone),
          status: conv.c.status,
          unread: conv.c.unreadCount,
          assignedTo: conv.c.assignedTo,
          customerId: conv.customer?.id ?? null,
          optedOut: conv.customer ? !conv.customer.smsOptIn : !!conv.prospect?.dndSms,
          prospectId: conv.prospect?.id ?? null,
          leadId: conv.c.leadId,
        }}
        canSend={can(actor, "inbox.send")}
        ai={can(actor, "inbox.send") && (await aiReady(actor.organizationId))}
        members={members.map((m) => ({ userId: m.userId, name: m.name }))}
        templates={templates.map((t) => ({ id: t.id, name: t.name, body: t.body }))}
        messages={conv.messages.map(({ m, senderName }) => ({
          id: m.id,
          direction: m.direction,
          body: m.body,
          media: m.media,
          status: m.status,
          error: m.error,
          sender: senderName,
          at: fmtTz(m.createdAt, tz, "MMM d, h:mm a"),
          day: fmtTz(m.createdAt, tz, "EEEE, MMMM d"),
        }))}
      />
    </InboxShell>
  );
}

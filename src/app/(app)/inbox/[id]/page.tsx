import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { getConversation, listTemplates, type ConversationFilter } from "@/server/domain/inbox";
import { assignableMembers } from "@/server/domain/jobs";
import { asTeam } from "@/lib/mentions";
import { formatPhone } from "@/lib/phone";
import { fmtTz } from "@/lib/tz-input";
import { aiReady } from "@/server/domain/ai";
import { visitorIsHere } from "@/lib/web-chat";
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
  const [templates, members] = await Promise.all([listTemplates(actor), assignableMembers(actor)]);
  const filter = (["open", "unread", "mine", "closed", "all"].includes(sp.filter ?? "") ? sp.filter : "open") as ConversationFilter;
  const tz = actor.timezone;
  const web = conv.c.channel === "web";
  return (
    <InboxShell actor={actor} activeId={id} filter={filter} q={sp.q}>
      <Thread
        key={id}
        conv={{
          id: conv.c.id,
          name: web ? (conv.c.contactName ?? "Website chat") : conv.customer?.displayName ?? conv.c.contactName ?? conv.prospect?.company ?? formatPhone(conv.c.contactPhone),
          phone: web ? (conv.c.visitorPhone ? formatPhone(conv.c.visitorPhone) : (conv.c.visitorEmail ?? "")) : formatPhone(conv.c.contactPhone),
          web: web
            ? {
                email: conv.c.visitorEmail,
                phone: conv.c.visitorPhone,
                textOk: conv.c.visitorTextOk,
                page: conv.c.visitorPage,
                here: visitorIsHere(conv.c.visitorSeenAt),
                looksLike: conv.customer?.displayName ?? null,
              }
            : null,
          status: conv.c.status,
          unread: conv.c.unreadCount,
          assignedTo: conv.c.assignedTo,
          customerId: conv.customer?.id ?? null,
          optedOut: web ? false : conv.customer ? !conv.customer.smsOptIn : !!conv.prospect?.dndSms,
          prospectId: conv.prospect?.id ?? null,
          leadId: conv.c.leadId,
        }}
        canSend={can(actor, "inbox.send")}
        ai={can(actor, "inbox.send") && (await aiReady(actor.organizationId))}
        members={members.map((m) => ({ userId: m.userId, name: m.name }))}
        templates={templates.map((t) => ({ id: t.id, name: t.name, body: t.body }))}
        team={asTeam(members, actor.userId)}
        messages={conv.messages.map(({ m, senderName }) => ({
          id: m.id,
          t: m.createdAt.getTime(),
          direction: m.direction,
          body: m.body,
          media: m.media,
          status: m.status,
          error: m.error,
          sender: senderName,
          at: fmtTz(m.createdAt, tz, "MMM d, h:mm a"),
          day: fmtTz(m.createdAt, tz, "EEEE, MMMM d"),
        }))}
        notes={conv.notes.map(({ n, who }) => ({
          id: n.id,
          t: n.createdAt.getTime(),
          body: n.body,
          who,
          mayDelete: can(actor, "inbox.send") && (n.userId === actor.userId || can(actor, "team.manage")),
          at: fmtTz(n.createdAt, tz, "MMM d, h:mm a"),
          day: fmtTz(n.createdAt, tz, "EEEE, MMMM d"),
        }))}
      />
    </InboxShell>
  );
}

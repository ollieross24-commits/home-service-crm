import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listChannels, listChatMessages } from "@/server/domain/inbox";
import { assignableMembers } from "@/server/domain/jobs";
import { AutoRefresh } from "@/components/crm/auto-refresh";
import { fmtTz } from "@/lib/tz-input";
import { TeamChat } from "./team-chat";

export const metadata: Metadata = { title: "Team chat" };

export default async function TeamChatPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const actor = await requirePagePermission("inbox.team_chat");
  const sp = await searchParams;
  const channels = await listChannels(actor);
  const activeId = sp.c && channels.some((c) => c.id === sp.c) ? sp.c : channels.find((c) => c.name === "general")?.id ?? channels[0]?.id;
  const [thread, members] = await Promise.all([activeId ? listChatMessages(actor, activeId) : null, assignableMembers(actor).catch(() => [])]);
  const tz = actor.timezone;
  return (
    <>
      <AutoRefresh seconds={6} />
      <TeamChat
        me={actor.userId!}
        canModerate={can(actor, "team.manage")}
        channels={channels.map((c) => ({ id: c.id, kind: c.kind, name: c.name, unread: c.id === activeId ? 0 : c.unread }))}
        activeId={activeId ?? null}
        members={members.filter((m) => m.userId !== actor.userId).map((m) => ({ userId: m.userId, name: m.name }))}
        messages={(thread?.messages ?? []).map(({ m, name }) => ({ id: m.id, userId: m.userId, name: name ?? "Former member", body: m.body, at: fmtTz(m.createdAt, tz, "MMM d, h:mm a") }))}
      />
    </>
  );
}

import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listChannels, listChatMessages } from "@/server/domain/inbox";
import { canSeeKind } from "@/server/domain/inbox/cards";
import { assignableMembers } from "@/server/domain/jobs";
import { AutoRefresh } from "@/components/crm/auto-refresh";
import { CARD_KINDS } from "@/lib/chat-cards";
import { fmtTz } from "@/lib/tz-input";
import { TeamChat } from "./team-chat";

export const metadata: Metadata = { title: "Team chat" };

export default async function TeamChatPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const actor = await requirePagePermission("inbox.team_chat");
  const sp = await searchParams;
  const channels = await listChannels(actor);
  const picked = !!sp.c && channels.some((c) => c.id === sp.c);
  const activeId = picked ? sp.c : (channels.find((c) => c.kind === "channel" && c.name === "general")?.id ?? channels[0]?.id);
  const [thread, members] = await Promise.all([activeId ? listChatMessages(actor, activeId) : null, assignableMembers(actor).catch(() => [])]);
  const tz = actor.timezone;
  const today = fmtTz(new Date(), tz, "yyyy-MM-dd");
  const when = (d: Date) => (fmtTz(d, tz, "yyyy-MM-dd") === today ? fmtTz(d, tz, "h:mm a") : fmtTz(d, tz, "MMM d"));
  return (
    <>
      <AutoRefresh seconds={6} />
      <TeamChat
        me={actor.userId!}
        myName={actor.userName}
        canModerate={can(actor, "team.manage")}
        channels={channels.map((c) => ({ id: c.id, kind: c.kind, name: c.name, unread: c.id === activeId ? 0 : c.unread, last: c.last, lastAt: c.lastAt ? when(c.lastAt) : null, members: c.memberCount }))}
        activeId={activeId ?? null}
        picked={picked}
        members={members.filter((m) => m.userId !== actor.userId).map((m) => ({ userId: m.userId, name: m.name }))}
        messages={(thread?.messages ?? []).map(({ m, name }) => ({
          id: m.id,
          userId: m.userId,
          name: name ?? "Former member",
          body: m.body,
          card: m.card ?? null,
          at: fmtTz(m.createdAt, tz, "h:mm a"),
          day: fmtTz(m.createdAt, tz, "yyyy-MM-dd") === today ? "Today" : fmtTz(m.createdAt, tz, "EEEE, MMM d"),
        }))}
        shareKinds={CARD_KINDS.filter((k) => canSeeKind(actor, k))}
      />
    </>
  );
}

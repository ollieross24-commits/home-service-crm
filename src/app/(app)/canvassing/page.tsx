import type { Metadata } from "next";
import { startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { canvassLeaderboard, canvassMap, mySession, recentSessions, sendRevisitReminders } from "@/server/domain/canvassing";
import { assignableMembers } from "@/server/domain/jobs";
import { focusPoint } from "@/lib/canvass";
import { CanvassView } from "./canvass-view";

export const metadata: Metadata = { title: "Canvassing" };

function periodStart(tz: string, period: "today" | "week" | "month") {
  const now = new TZDate(Date.now(), tz);
  const d = period === "today" ? startOfDay(now) : period === "week" ? startOfWeek(now, { weekStartsOn: 1 }) : startOfMonth(now);
  return new Date(d.getTime());
}

export default async function CanvassingPage({ searchParams }: { searchParams: Promise<{ board?: string; door?: string; revisits?: string; territory?: string; view?: string; lat?: string; lng?: string; z?: string }> }) {
  const actor = await requirePagePermission("canvassing.view");
  const sp = await searchParams;
  // Cheap, and means a reminder never waits for the overnight run.
  await sendRevisitReminders(actor.organizationId).catch(() => 0);
  const period = sp.board === "week" || sp.board === "month" ? sp.board : "today";
  const [map, board, members, session, sessions] = await Promise.all([
    canvassMap(actor),
    canvassLeaderboard(actor, periodStart(actor.timezone, period)),
    can(actor, "canvassing.manage") ? assignableMembers(actor) : Promise.resolve([]),
    mySession(actor),
    recentSessions(actor),
  ]);
  return (
    <CanvassView
      me={actor.userId!}
      perms={{ manage: can(actor, "canvassing.manage"), createLead: can(actor, "leads.create"), seeTeam: can(actor, "canvassing.view_team_location"), textArea: can(actor, "canvassing.manage") && can(actor, "inbox.send") }}
      statuses={map.statuses.map((s) => ({ id: s.id, key: s.key, label: s.label, color: s.color }))}
      pins={map.pins.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, address: p.address, statusId: p.statusId, note: p.note, visits: p.visitCount, lastVisitedAt: p.lastVisitedAt?.toISOString() ?? null, lastVisitedBy: p.lastVisitedBy, leadId: p.leadId, createdBy: p.createdBy, revisitAt: p.revisitAt?.toISOString() ?? null, revisitBy: p.revisitBy, revisitName: p.revisitName, revisitRemind: p.revisitRemind }))}
      territories={map.territories.map(({ t, assigneeName }) => ({ id: t.id, name: t.name, color: t.color, polygon: t.polygon, assignedTo: t.assignedTo, assigneeName, lastWorkedAt: t.lastWorkedAt?.toISOString() ?? null }))}
      team={map.team.filter((t) => t.userId !== actor.userId).map((t) => ({ userId: t.userId, name: t.name, lat: t.lat, lng: t.lng, at: t.recordedAt.toISOString() }))}
      board={{ period, rows: board }}
      members={members.map((m) => ({ userId: m.userId, name: m.name }))}
      focusDoor={sp.door ?? null}
      focusTerritory={sp.territory ?? null}
      focusPoint={focusPoint(sp)}
      initialView={sp.view === "territories" ? "territories" : "map"}
      session={session}
      sessions={sessions}
      showRevisits={sp.revisits === "1"}
      tz={actor.timezone}
      currency={actor.currency}
    />
  );
}

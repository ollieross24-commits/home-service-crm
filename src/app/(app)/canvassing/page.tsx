import type { Metadata } from "next";
import { startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { canvassLeaderboard, canvassMap } from "@/server/domain/canvassing";
import { assignableMembers } from "@/server/domain/jobs";
import { CanvassView } from "./canvass-view";

export const metadata: Metadata = { title: "Canvassing" };

function periodStart(tz: string, period: "today" | "week" | "month") {
  const now = new TZDate(Date.now(), tz);
  const d = period === "today" ? startOfDay(now) : period === "week" ? startOfWeek(now, { weekStartsOn: 1 }) : startOfMonth(now);
  return new Date(d.getTime());
}

export default async function CanvassingPage({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  const actor = await requirePagePermission("canvassing.view");
  const sp = await searchParams;
  const period = sp.board === "week" || sp.board === "month" ? sp.board : "today";
  const [map, board, members] = await Promise.all([canvassMap(actor), canvassLeaderboard(actor, periodStart(actor.timezone, period)), can(actor, "canvassing.manage") ? assignableMembers(actor) : Promise.resolve([])]);
  return (
    <CanvassView
      me={actor.userId!}
      perms={{ manage: can(actor, "canvassing.manage"), createLead: can(actor, "leads.create"), seeTeam: can(actor, "canvassing.view_team_location") }}
      statuses={map.statuses.map((s) => ({ id: s.id, key: s.key, label: s.label, color: s.color }))}
      pins={map.pins.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, address: p.address, statusId: p.statusId, note: p.note, visits: p.visitCount, lastVisitedAt: p.lastVisitedAt?.toISOString() ?? null, leadId: p.leadId, createdBy: p.createdBy }))}
      territories={map.territories.map(({ t, assigneeName }) => ({ id: t.id, name: t.name, color: t.color, polygon: t.polygon, assignedTo: t.assignedTo, assigneeName }))}
      team={map.team.filter((t) => t.userId !== actor.userId).map((t) => ({ userId: t.userId, name: t.name, lat: t.lat, lng: t.lng, at: t.recordedAt.toISOString() }))}
      board={{ period, rows: board }}
      members={members.map((m) => ({ userId: m.userId, name: m.name }))}
    />
  );
}

import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listInvitations, listMembers, listRoles } from "@/server/domain/team";
import { listCrews } from "@/server/domain/jobs";
import { PERMISSION_GROUPS } from "@/server/auth/permissions";
import { PageHeader } from "@/components/ui/misc";
import { TeamView } from "./team-view";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ invite?: string; tab?: string }> }) {
  const actor = await requirePagePermission("team.view");
  const sp = await searchParams;
  const [members, invites, roles, crews] = await Promise.all([listMembers(actor), listInvitations(actor), listRoles(actor), listCrews(actor)]);
  const groups = Object.entries(PERMISSION_GROUPS).map(([key, g]) => ({
    key,
    label: g.label,
    perms: Object.entries(g.perms).map(([p, label]) => ({ code: `${key}.${p}`, label: label as string })),
  }));
  return (
    <>
      <PageHeader title="Team" description="Everyone who works in the business, what they can access, and pending invitations." />
      <TeamView
        me={{ userId: actor.userId!, roleKey: actor.roleKey }}
        canManage={can(actor, "team.manage")}
        canManageRoles={can(actor, "team.manage_roles")}
        members={members.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() }))}
        invites={invites.map((i) => ({ ...i, expiresAt: i.expiresAt.toISOString(), createdAt: i.createdAt.toISOString() }))}
        roles={roles}
        permissionGroups={groups}
        openInvite={sp.invite === "1"}
        initialTab={sp.tab ?? "members"}
        crews={crews.map((c) => ({ id: c.id, name: c.name, color: c.color, members: c.members.map((m) => ({ userId: m.userId, name: m.name, isLead: m.isLead })) }))}
      />
    </>
  );
}

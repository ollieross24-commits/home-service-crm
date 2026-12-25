import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { listInvitations, listMembers, listRoles } from "@/server/domain/team";
import { listCrews } from "@/server/domain/jobs";
import { PERMISSION_GROUPS } from "@/server/auth/permissions";
import { PageHeader } from "@/components/ui/misc";
import { onboardingOverview, teamLeaderboard } from "@/server/domain/team/hub";
import { getOrganization } from "@/server/domain/organizations";
import { NAV } from "@/components/shell/nav";
import { allowsIndustry } from "@/lib/industries";
import { TeamView } from "./team-view";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string; tab?: string }>;
}) {
  const actor = await requirePagePermission("team.view");
  const sp = await searchParams;
  const [members, invites, roles, crews, onboarding, board, org] =
    await Promise.all([
      listMembers(actor),
      listInvitations(actor),
      listRoles(actor),
      listCrews(actor),
      onboardingOverview(actor),
      teamLeaderboard(actor, "month"),
      getOrganization(actor),
    ]);
  const colorOf = new Map(members.map((m) => [m.userId, m.color]));
  const pages = NAV.filter((g) => g.key !== "system").flatMap((g) =>
    g.items
      .filter(
        // Training shows for everyone in a client account, so there's nothing to choose.
        (i) => !i.training && allowsIndustry(i.industry, actor.industries),
      )
      .map((i) => ({
        key: i.key,
        label: i.label,
        group: g.label,
        anyOf: i.anyOf as string[],
      })),
  );
  const groups = Object.entries(PERMISSION_GROUPS).map(([key, g]) => ({
    key,
    label: g.label,
    perms: Object.entries(g.perms).map(([p, label]) => ({
      code: `${key}.${p}`,
      label: label as string,
    })),
  }));
  return (
    <>
      <PageHeader
        title="Team"
        description="Who works here, what they can open, what they still need to sign or watch, and who's leading this month."
      />
      <TeamView
        me={{ userId: actor.userId!, roleKey: actor.roleKey }}
        canManage={can(actor, "team.manage")}
        canManageRoles={can(actor, "team.manage_roles")}
        members={members.map((m) => ({
          ...m,
          createdAt: m.createdAt.toISOString(),
        }))}
        invites={invites.map((i) => ({
          ...i,
          expiresAt: i.expiresAt.toISOString(),
          createdAt: i.createdAt.toISOString(),
        }))}
        roles={roles}
        permissionGroups={groups}
        openInvite={sp.invite === "1"}
        initialTab={sp.tab ?? "members"}
        onboarding={{
          items: onboarding.items.map((i) => ({
            id: i.id,
            kind: i.kind,
            title: i.title,
            body: i.body,
            url: i.url,
            required: i.required,
            fileName: i.fileName,
            assignedUserIds: i.assignedUserIds,
          })),
          done: onboarding.done.map((d) => ({
            ...d,
            completedAt: d.completedAt.toISOString(),
          })),
          people: onboarding.people.map((p) => ({
            userId: p.userId,
            name: p.name,
            color: colorOf.get(p.userId) ?? null,
          })),
          signer: onboarding.signer,
          companyName: onboarding.companyName,
        }}
        leaderboard={board}
        currency={actor.currency}
        pages={pages}
        menus={org.settings.roleMenus ?? {}}
        crews={crews.map((c) => ({
          id: c.id,
          name: c.name,
          color: c.color,
          members: c.members.map((m) => ({
            userId: m.userId,
            name: m.name,
            isLead: m.isLead,
          })),
        }))}
      />
    </>
  );
}

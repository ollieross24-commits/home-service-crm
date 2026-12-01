import type { ReactNode } from "react";
import { requireActor } from "@/server/auth/context";
import { canAny } from "@/server/domain/_core/actor";
import { listMyNotifications } from "@/server/domain/notifications";
import { AppShell } from "@/components/shell/app-shell";
import { LIVE_MODULES, NAV, QUICK_ACTIONS } from "@/components/shell/nav";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => canAny(actor, i.anyOf) && (!i.industry || (actor.industries ?? []).includes(i.industry))) })).filter((g) => g.items.length > 0);
  const quickActions = QUICK_ACTIONS.filter((a) => LIVE_MODULES.has(a.module) && canAny(actor, a.anyOf)).map(({ label, href }) => ({ label, href }));
  const { unread } = await listMyNotifications(actor, 1);
  return (
    <AppShell
      user={{ name: actor.userName, email: actor.userEmail }}
      orgName={actor.organizationName}
      roleName={actor.roleName}
      groups={groups}
      quickActions={quickActions}
      unread={unread}
    >
      {children}
    </AppShell>
  );
}

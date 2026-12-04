import type { ReactNode } from "react";
import { billingReady } from "@/server/integrations/billing";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { billingState } from "@/server/domain/billing";
import { listMyBusinesses } from "@/server/domain/organizations";
import { businessKind } from "@/lib/industries";
import { requireActor } from "@/server/auth/context";
import { canAny } from "@/server/domain/_core/actor";
import { listMyNotifications } from "@/server/domain/notifications";
import { AppShell } from "@/components/shell/app-shell";
import { LIVE_MODULES, NAV, QUICK_ACTIONS } from "@/components/shell/nav";

/** My day is for people out in the field; owners and office staff run things from the dashboard. */
const FIELD_ROLES = new Set(["technician", "sales"]);

export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  const [org] = await systemDb().select({ billingStatus: organizations.billingStatus, trialEndsAt: organizations.trialEndsAt, billingPeriodEnd: organizations.billingPeriodEnd, settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
  const billing = billingState(org, new Date(), await billingReady());
  // Data is never deleted: when the subscription ends, everything waits behind the billing page.
  if (!billing.allowed) redirect("/billing");
  // Menus by role (Team → Access) trim the menu; permissions still decide what can be opened. Owners always see everything.
  const menu = actor.roleKey && actor.roleKey !== "owner" ? org?.settings.roleMenus?.[actor.roleKey] : undefined;
  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => canAny(actor, i.anyOf) && (!i.fieldRoles || FIELD_ROLES.has(actor.roleKey ?? "")) && (!i.industry || (actor.industries ?? []).includes(i.industry)) && (g.key === "system" || !menu || menu.includes(i.key))),
  })).filter((g) => g.items.length > 0);
  const visible = new Set(groups.flatMap((g) => g.items.map((i) => i.key)));
  const quickActions = QUICK_ACTIONS.filter((a) => LIVE_MODULES.has(a.module) && visible.has(a.module) && canAny(actor, a.anyOf)).map(({ label, href, module }) => ({ label, href, module }));
  const { unread } = await listMyNotifications(actor, 1);
  const mine = await listMyBusinesses(actor.userId!);
  const switcher = {
    currentId: actor.organizationId,
    canAdd: mine.some((b) => b.roleKey === "owner"),
    businesses: mine.map((b) => ({ id: b.id, name: b.name, roleName: b.roleName, kind: businessKind(b.industries) })),
  };
  return (
    <AppShell
      user={{ name: actor.userName, email: actor.userEmail }}
      orgName={actor.organizationName}
      roleName={actor.roleName}
      groups={groups}
      quickActions={quickActions}
      unread={unread}
      switcher={switcher}
    >
      {billing.enforced && billing.message && (billing.status === "past_due" || (billing.status === "trialing" && (billing.trialDaysLeft ?? 0) <= 7)) && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-4 py-2.5 text-[13.5px]">
          <span className="flex-1">{billing.message}</span>
          <Link href="/settings/billing" className="font-medium text-primary hover:underline">
            {billing.status === "past_due" ? "Update card" : "Subscribe"}
          </Link>
        </div>
      )}
      {children}
    </AppShell>
  );
}

import { Suspense } from "react";
import type { ReactNode } from "react";
import { after } from "next/server";
import { billingReady } from "@/server/integrations/billing";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { billingStateOf } from "@/server/domain/billing";
import { CallBar } from "@/components/calling/call-bar";
import { SetupGuide } from "@/components/shell/setup-guide";
import { listMyBusinesses } from "@/server/domain/organizations";
import { allowsIndustry, businessKind } from "@/lib/industries";
import { requireActor } from "@/server/auth/context";
import { canAny } from "@/server/domain/_core/actor";
import { listMyNotifications } from "@/server/domain/notifications";
import { AppShell } from "@/components/shell/app-shell";
import { hasTraining } from "@/server/domain/courses/learn";
import { personalAiReady } from "@/server/domain/ai";
import { staffRole } from "@/server/domain/platform";
import { heartbeat } from "@/server/events/heartbeat";
import { LIVE_MODULES, NAV, QUICK_ACTIONS } from "@/components/shell/nav";

/** My day is for people out in the field; owners and office staff run things from the dashboard. */
const FIELD_ROLES = new Set(["technician", "sales"]);

/** Actions run as part of the page they were pressed on. Reading a website or looking several things up takes the AI a while. */
export const maxDuration = 120;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  after(heartbeat);
  const [org] = await systemDb().select({ billingStatus: organizations.billingStatus, trialEndsAt: organizations.trialEndsAt, billingPeriodEnd: organizations.billingPeriodEnd, settings: organizations.settings, suspendedAt: organizations.suspendedAt, suspendedReason: organizations.suspendedReason }).from(organizations).where(eq(organizations.id, actor.organizationId));
  const { state: billing } = await billingStateOf(actor.organizationId);
  // Past the trial without a plan the app stays open to look around; saving changes asks for the plan (billing/gate).
  const limited = !billing.allowed;
  const vending = (actor.industries ?? []).includes("vending");
  // Menus by role (Team → Access) trim the menu; permissions still decide what can be opened. Owners always see everything.
  const menu = actor.roleKey && actor.roleKey !== "owner" ? org?.settings.roleMenus?.[actor.roleKey] : undefined;
  const taught = await hasTraining(actor.organizationId);
  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => canAny(actor, i.anyOf) && (!i.fieldRoles || FIELD_ROLES.has(actor.roleKey ?? "")) && allowsIndustry(i.industry, actor.industries) && (!i.training || taught) && (g.key === "system" || i.training || !menu || menu.includes(i.key))),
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
      user={{ name: actor.userName, email: actor.userEmail, staff: Boolean(await staffRole(actor.userId)) }}
      orgName={actor.organizationName}
      roleName={actor.roleName}
      groups={groups}
      quickActions={quickActions}
      unread={unread}
      switcher={switcher}
      assistant={await personalAiReady(actor)}
      trial={billing.status === "trialing" && billing.allowed && billing.trialDaysLeft !== null && billing.trialDaysLeft > 0 ? { daysLeft: billing.trialDaysLeft, canPick: actor.roleKey === "owner" } : null}
    >
      {org?.suspendedAt && (
        <div role="alert" className="mb-4 rounded-lg border border-danger/40 bg-danger-soft px-4 py-2.5 text-body">
          This business is suspended by Squall{org.suspendedReason ? `: ${org.suspendedReason}` : ""}. Everything is still here to look at, but nothing can be changed. Contact Squall support to sort it out.
        </div>
      )}
      {org?.settings.demo && (
        <div className="mb-4 rounded-lg border border-primary/30 bg-primary-soft px-4 py-2.5 text-body text-primary-soft-foreground">
          You&apos;re in a demo business. Everything here is made up, and nothing is sent to anyone. Switch back to your business with the name at the top.
        </div>
      )}
      {limited && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warning/40 bg-warning-soft px-4 py-2.5 text-body">
          <span className="min-w-0 flex-1">
            {billing.message}.{" "}
            {vending ? "Your first vending location, its machines, stock and margins stay free. Everything else is view-only until you subscribe." : "Everything is still here to look at. Subscribe to keep adding and changing things."}
          </span>
          {actor.roleKey === "owner" && (
            <Link href="/settings/plan" className="font-medium text-primary hover:underline">
              See plans
            </Link>
          )}
        </div>
      )}
      {!limited && billing.enforced && billing.message && billing.status === "past_due" && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-4 py-2.5 text-body">
          <span className="flex-1">{billing.message}</span>
          <Link href="/settings/plan" className="font-medium text-primary hover:underline">
            Update card
          </Link>
        </div>
      )}
      {children}
      <CallBar />
      {actor.roleKey === "owner" && (
        <Suspense>
          <SetupGuide industries={actor.industries ?? []} />
        </Suspense>
      )}
    </AppShell>
  );
}

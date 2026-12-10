import type { Metadata } from "next";
import { and, count, eq } from "drizzle-orm";
import { requireActor } from "@/server/auth/context";
import { systemDb } from "@/server/db/client";
import { memberships, organizations } from "@/server/db/schema";
import { billingStateOf } from "@/server/domain/billing";
import { homeFor, isServiceBusiness } from "@/lib/industries";
import { SQUALL_PLANS, planFor, smallestPlanFor } from "@/lib/squall-plans";
import { formatMoney } from "@/lib/money";
import { Welcome } from "./welcome";

export const metadata: Metadata = { title: "Welcome to Squall" };

/** Straight after sign-up: a short tour of how Squall works, then the plans and the free trial. */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ plans?: string }> }) {
  const plansOnly = (await searchParams).plans === "1";
  const actor = await requireActor();
  const [{ state }, [org], [{ n }]] = await Promise.all([
    billingStateOf(actor.organizationId),
    systemDb().select({ currency: organizations.currency, settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId)),
    systemDb().select({ n: count() }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.status, "active"))),
  ]);
  const people = Number(n);
  const smallest = smallestPlanFor(actor.industries ?? [], people);
  const service = isServiceBusiness(actor.industries);
  const team = org?.settings.onboarding?.teamSize;
  const sized = !service ? "squall_vending" : team === "solo" ? "squall_service_solo" : team === "small" || !team ? "squall_service_team" : "squall_service_crew";
  // The plan they already picked, else the one that fits the team size they gave at sign-up.
  const suggested = planFor(actor.industries ?? [], people, org?.settings.plan ?? sized).key;
  const plans = SQUALL_PLANS.filter((p) => (service ? p.key !== "squall_vending" : p.key === "squall_vending")).map((p) => ({
    key: p.key,
    name: p.name.replace(/^Service · /, ""),
    people: p.people,
    price: formatMoney(p.cents, org?.currency ?? "CAD", { showCents: false }),
    suggested: p.key === sized,
    fits: p.max >= smallest.max,
  }));
  return (
    <Welcome
      firstName={actor.userName.split(" ")[0] ?? ""}
      businessName={actor.organizationName}
      service={service}
      next={homeFor(actor.industries)}
      trialDaysLeft={state.status === "trialing" ? Math.max(state.trialDaysLeft ?? 14, 0) : null}
      plans={plans}
      picked={suggested}
      plansOnly={plansOnly}
    />
  );
}

import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { requireActor } from "@/server/auth/context";
import { systemDb } from "@/server/db/client";
import { organizations } from "@/server/db/schema";
import { billingStateOf } from "@/server/domain/billing";
import { homeFor, isServiceBusiness } from "@/lib/industries";
import { SQUALL_PLANS } from "@/lib/squall-plans";
import { formatMoney } from "@/lib/money";
import { Welcome } from "./welcome";

export const metadata: Metadata = { title: "Welcome to Squall" };

/** Straight after sign-up: a short tour of how Squall works, then the plans and the free trial. */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ plans?: string }> }) {
  const plansOnly = (await searchParams).plans === "1";
  const actor = await requireActor();
  const [{ state }, [org]] = await Promise.all([
    billingStateOf(actor.organizationId),
    systemDb().select({ currency: organizations.currency, settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId)),
  ]);
  const service = isServiceBusiness(actor.industries);
  const team = org?.settings.onboarding?.teamSize;
  const suggested = !service ? "squall_vending" : team === "solo" ? "squall_service_solo" : team === "small" || !team ? "squall_service_team" : "squall_service_crew";
  const plans = SQUALL_PLANS.filter((p) => (service ? p.key !== "squall_vending" : p.key === "squall_vending")).map((p) => ({
    key: p.key,
    name: p.name.replace(/^Service · /, ""),
    people: p.people,
    price: formatMoney(p.cents, org?.currency ?? "CAD", { showCents: false }),
    suggested: p.key === suggested,
  }));
  return (
    <Welcome
      firstName={actor.userName.split(" ")[0] ?? ""}
      businessName={actor.organizationName}
      service={service}
      next={homeFor(actor.industries)}
      trialDaysLeft={state.status === "trialing" ? Math.max(state.trialDaysLeft ?? 14, 0) : null}
      plans={plans}
      plansOnly={plansOnly}
    />
  );
}

import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { binPickupZones, lightMeasurements, organizations } from "@/server/db/schema";
import type { SetupFacts } from "@/lib/onboarding";
import { lightingPriced } from "@/lib/lighting";
import { detailingPriced } from "@/lib/detailing";

/** First-week progress for each trade the business runs. Filled in as each trade's module records work. */
export async function tradeSetupFacts(tx: Tx, organizationId: string, industries: readonly string[]): Promise<Partial<SetupFacts>> {
  const facts: Partial<SetupFacts> = {};
  if (industries.includes("holiday_lighting")) {
    const [[org], [m]] = await Promise.all([
      tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId)),
      tx.select({ n: count() }).from(lightMeasurements).where(and(eq(lightMeasurements.organizationId, organizationId), isNull(lightMeasurements.deletedAt))),
    ]);
    facts.lightingPriced = lightingPriced(org?.settings?.lighting);
    facts.measurements = m?.n ?? 0;
  }
  if (industries.includes("bin_cleaning")) {
    const [z] = await tx.select({ n: count() }).from(binPickupZones).where(and(eq(binPickupZones.organizationId, organizationId), isNull(binPickupZones.deletedAt)));
    facts.pickupZones = z?.n ?? 0;
  }
  if (industries.includes("car_detailing")) {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
    facts.vehiclePriced = detailingPriced(org?.settings?.detailing);
  }
  return facts;
}

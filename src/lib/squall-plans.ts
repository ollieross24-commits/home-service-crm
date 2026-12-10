/**
 * What Squall costs each business, per month in CAD. Service businesses pay by team size; vending-only
 * businesses pay a flat rate. The lookup key names the Stripe price, so prices are found without saving ids.
 */
export const SQUALL_PLANS = [
  { key: "squall_service_solo", name: "Service · Solo", cents: 3000, people: "Just you", max: 1 },
  { key: "squall_service_team", name: "Service · Team", cents: 5000, people: "Up to 5 people", max: 5 },
  { key: "squall_service_crew", name: "Service · Crew", cents: 10000, people: "6 to 15 people", max: 15 },
  { key: "squall_vending", name: "Vending", cents: 2500, people: "Any team size", max: Infinity },
] as const;

export type SquallPlan = (typeof SQUALL_PLANS)[number];

/** The smallest plan a business can be on: vending-only businesses get Vending; everyone else is priced by active people. */
export function smallestPlanFor(industries: readonly string[], activePeople: number): SquallPlan {
  if (industries.length > 0 && industries.every((i) => i === "vending")) return SQUALL_PLANS[3];
  if (activePeople <= 1) return SQUALL_PLANS[0];
  if (activePeople <= 5) return SQUALL_PLANS[1];
  return SQUALL_PLANS[2];
}

/**
 * The plan a business is on: the one the owner picked, unless the team has outgrown it, then the smallest that fits.
 * Picking a bigger plan than the team needs is allowed (room to hire); a smaller one isn't.
 */
export function planFor(industries: readonly string[], activePeople: number, chosen?: string | null): SquallPlan {
  const min = smallestPlanFor(industries, activePeople);
  if (min.key === "squall_vending" || !chosen) return min;
  const pick = SQUALL_PLANS.find((p) => p.key === chosen && p.key !== "squall_vending");
  return pick && pick.max >= min.max ? pick : min;
}

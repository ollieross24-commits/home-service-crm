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

/** The plan for a business: vending-only businesses get Vending; everyone else is priced by active people. */
export function planFor(industries: readonly string[], activePeople: number): SquallPlan {
  if (industries.length > 0 && industries.every((i) => i === "vending")) return SQUALL_PLANS[3];
  if (activePeople <= 1) return SQUALL_PLANS[0];
  if (activePeople <= 5) return SQUALL_PLANS[1];
  return SQUALL_PLANS[2];
}

/**
 * What a business does. One business (one name, one subscription) can run several trades; each trade switches on its
 * own screens and starting data. Vending works differently (no jobs or crews), so a vending-only business gets its own
 * home screen.
 */
export const INDUSTRY_KEYS = ["exterior_cleaning", "holiday_lighting", "bin_cleaning", "car_detailing", "snow_clearing", "vending", "agency"] as const;
export type Industry = (typeof INDUSTRY_KEYS)[number];

/** Trades that run on quotes, jobs, crews and scheduling. */
export const SERVICE_TRADES = ["exterior_cleaning", "holiday_lighting", "bin_cleaning", "car_detailing", "snow_clearing"] as const satisfies readonly Industry[];
export type ServiceTrade = (typeof SERVICE_TRADES)[number];

export const INDUSTRIES: { key: Industry; label: string; description: string }[] = [
  { key: "exterior_cleaning", label: "Exterior cleaning", description: "Windows, pressure washing, gutters, soft wash, roofs and solar panels." },
  { key: "holiday_lighting", label: "Holiday & permanent lighting", description: "Christmas light installs and takedowns, and permanent roofline lights." },
  { key: "bin_cleaning", label: "Trash bin cleaning", description: "Bin washing routes planned around garbage day, on subscription." },
  { key: "car_detailing", label: "Car detailing", description: "Mobile or shop detailing, ceramic coatings and wash memberships." },
  { key: "snow_clearing", label: "Snow clearing", description: "Walkways, steps and driveways cleared after every storm: a client list, storm runs, routes and invoices." },
  { key: "vending", label: "Vending & kiosks", description: "Snack and drink machines or rental kiosks: locations, hosts, restocking, routes and host payouts." },
];

/**
 * An outbound-calling business (an agency that sells by cold call). It isn't in the public picker: only a Squall
 * platform owner can create or switch to it (checked on the server), and its screens check the same thing.
 */
export const AGENCY_INDUSTRY = { key: "agency" as const, label: "Outbound sales agency", description: "Cold-call CRM: prospect lists, a power dialer with scripts, callbacks, a pipeline and call stats." };

export const industryLabel = (k: string) => INDUSTRIES.find((i) => i.key === k)?.label ?? k;

export const isIndustry = (v: unknown): v is Industry => (INDUSTRY_KEYS as readonly unknown[]).includes(v);

/** A business with no trades recorded predates trades and is a service business. */
export function isServiceBusiness(industries: readonly string[] | undefined) {
  return !industries?.length || industries.some((i) => (SERVICE_TRADES as readonly string[]).includes(i));
}

/** A business that only runs outbound calling (no jobs, crews or machines). */
export const isAgencyOnly = (industries: readonly string[] | undefined) => !!industries?.length && industries.every((i) => i === "agency");

/** Menu items are tagged with a trade, or with "service" for anything every service trade uses (jobs, schedule, quotes). */
export type IndustryGate = Industry | "service";

export function allowsIndustry(gate: IndustryGate | undefined, industries: readonly string[] | undefined) {
  if (!gate) return true;
  if (gate === "service") return isServiceBusiness(industries);
  return (industries ?? []).includes(gate);
}

/** Where a business's home screen is: vending-only businesses open on the restock board. */
export function homeFor(industries: readonly string[] | undefined) {
  if (isAgencyOnly(industries)) return "/outbound";
  return isServiceBusiness(industries) ? "/dashboard" : "/vending";
}

/** The colour and label a business gets in the switcher. */
export type BusinessKind = "exterior_cleaning" | "vending" | "agency";

export function businessKind(industries: readonly string[] | undefined): BusinessKind {
  if (isAgencyOnly(industries)) return "agency";
  return isServiceBusiness(industries) ? "exterior_cleaning" : "vending";
}

export const KIND_LABEL: Record<BusinessKind, string> = { exterior_cleaning: "Service business", vending: "Vending business", agency: "Outbound agency" };

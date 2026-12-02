export const INDUSTRY_KEYS = ["exterior_cleaning", "vending"] as const;
export type Industry = (typeof INDUSTRY_KEYS)[number];

export const INDUSTRIES: { key: Industry; label: string; description: string }[] = [
  { key: "exterior_cleaning", label: "Service business", description: "You do the work on site: quotes, scheduling, crews, recurring plans and getting paid." },
  { key: "vending", label: "Vending & kiosks", description: "Snack and drink machines or rental kiosks: locations, hosts, restocking, routes and host payouts." },
];

/** Where a business's home screen is: vending businesses open on the restock board. */
export function homeFor(industries: readonly string[] | undefined) {
  return industries?.includes("exterior_cleaning") || !industries?.length ? "/dashboard" : "/vending";
}

export function businessKind(industries: readonly string[] | undefined): Industry {
  return industries?.includes("vending") && !industries.includes("exterior_cleaning") ? "vending" : "exterior_cleaning";
}

export const KIND_LABEL: Record<Industry, string> = { exterior_cleaning: "Service business", vending: "Vending business" };

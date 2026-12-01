export const INDUSTRY_KEYS = ["exterior_cleaning", "vending"] as const;
export type Industry = (typeof INDUSTRY_KEYS)[number];

export const INDUSTRIES: { key: Industry; label: string; description: string }[] = [
  { key: "exterior_cleaning", label: "Exterior cleaning & home services", description: "Window, gutter, house and roof washing: estimates, jobs, crews and service plans." },
  { key: "vending", label: "Vending & kiosks", description: "Snack/drink machines and rental kiosks (e.g. power banks): locations, hosts, restocking, routes and host payouts." },
];

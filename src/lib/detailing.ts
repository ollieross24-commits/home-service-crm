/**
 * Detailing prices by vehicle size. A detail on a three-row SUV takes far longer than on a sedan, so every service
 * has a price per size. Sizes left blank follow the service's base price times the size's usual step up.
 */

export const VEHICLE_SIZES = ["car", "small_suv", "large_suv", "oversize"] as const;
export type VehicleSize = (typeof VEHICLE_SIZES)[number];

export const SIZE_LABEL: Record<VehicleSize, string> = {
  car: "Car / sedan / coupe",
  small_suv: "Small SUV / small truck",
  large_suv: "Large SUV / full-size truck / minivan",
  oversize: "Oversize (van, lifted, 3-row XL)",
};

/** Usual step up from the car price when a size has no price of its own. */
export const SIZE_STEP: Record<VehicleSize, number> = { car: 1, small_suv: 1.15, large_suv: 1.3, oversize: 1.5 };

export const EXTRAS = ["pet_hair", "heavy_soil", "odour", "stains"] as const;
export type Extra = (typeof EXTRAS)[number];
export const EXTRA_LABEL: Record<Extra, string> = {
  pet_hair: "Pet hair removal",
  heavy_soil: "Heavy dirt, sand or mud",
  odour: "Smoke or odour treatment",
  stains: "Stain extraction",
};

export type DetailingPrices = {
  /** Cents per size, by service id. A missing size uses the base price × the size step. */
  services: Record<string, Partial<Record<VehicleSize, number>>>;
  extras: Record<Extra, number>;
};

export const DEFAULT_DETAILING_PRICES: DetailingPrices = { services: {}, extras: { pet_hair: 0, heavy_soil: 0, odour: 0, stains: 0 } };

export function detailingPrices(saved?: Partial<DetailingPrices> | null): DetailingPrices {
  return { services: { ...saved?.services }, extras: { ...DEFAULT_DETAILING_PRICES.extras, ...saved?.extras } };
}

/** True once at least one service has a price for a size. */
export const detailingPriced = (p?: Partial<DetailingPrices> | null) => !!p?.services && Object.values(p.services).some((s) => Object.values(s ?? {}).some((v) => (v ?? 0) > 0));

/** A service's price for one size: its own price, else the car price (or base price) stepped up, rounded to the dollar. */
export function sizePrice(prices: DetailingPrices, service: { id: string; basePriceCents: number }, size: VehicleSize) {
  const own = prices.services[service.id]?.[size];
  if (own != null && own > 0) return own;
  const car = prices.services[service.id]?.car;
  const base = car != null && car > 0 ? car : service.basePriceCents;
  return Math.round((base * SIZE_STEP[size]) / 100 + 1e-9) * 100;
}

export type VehicleQuoteLine = { serviceId: string | null; name: string; unitCents: number };

export function priceVehicle(
  prices: DetailingPrices,
  services: readonly { id: string; name: string; basePriceCents: number }[],
  size: VehicleSize,
  extras: readonly Extra[] = [],
): { lines: VehicleQuoteLine[]; totalCents: number } {
  const lines: VehicleQuoteLine[] = services.map((s) => ({ serviceId: s.id, name: s.name, unitCents: sizePrice(prices, s, size) }));
  for (const e of extras) if (prices.extras[e] > 0) lines.push({ serviceId: null, name: EXTRA_LABEL[e], unitCents: prices.extras[e] });
  return { lines, totalCents: lines.reduce((t, l) => t + l.unitCents, 0) };
}

/** Common models by size, so adding a vehicle picks the size for you (it can be changed). */
const OVERSIZE = /sprinter|transit(?! connect)|promaster(?! city)|express|savana|nv\d|e-?\d{3}|suburban|yukon xl|expedition max|sequoia|armada|excursion|hd\b|2500|3500|f-?250|f-?350|super duty/;
const LARGE = /f-?150|silverado|sierra|ram\b|1500|tundra|titan|tahoe|yukon|expedition|navigator|escalade|durango|traverse|explorer|pilot|highlander|grand highlander|palisade|telluride|atlas|ascent|pathfinder|4runner|land cruiser|gx|lx|qx80|sienna|odyssey|pacifica|carnival|grand caravan|caravan|sedona|x7|gls|q7|xc90|model x|wagoneer|grand cherokee l|bronco(?! sport)|wrangler unlimited|r1s|r1t|cybertruck|lightning/;
const SMALL = /rav4|cr-?v|escape|rogue|tucson|santa fe|equinox|terrain|cx-?\d{1,2}|forester|outback|crosstrek|kona|seltos|sportage|sorento|tiguan|taos|compass|cherokee|renegade|bronco sport|edge|blazer|trax|encore|envision|hr-?v|qashqai|kicks|venza|corolla cross|mach-?e|model y|ioniq 5|ev6|id\.?4|x[1-5]\b|q[3-5]\b|glc|gla|glb|xc[46]0|rdx|nx|rx|ux|mdx|macan|tacoma|colorado|canyon|ranger|frontier|ridgeline|maverick|santa cruz|gladiator|wrangler|transit connect|promaster city/;

export function guessSize(make: string | null | undefined, model: string | null | undefined): VehicleSize {
  const m = `${make ?? ""} ${model ?? ""}`.toLowerCase();
  if (OVERSIZE.test(m)) return "oversize";
  if (LARGE.test(m)) return "large_suv";
  if (SMALL.test(m)) return "small_suv";
  return "car";
}

export const vehicleName = (v: { year?: number | null; make?: string | null; model?: string | null; color?: string | null }) =>
  [v.year, v.make, v.model].filter(Boolean).join(" ") + (v.color ? ` (${v.color})` : "") || "Vehicle";

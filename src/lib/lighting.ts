/**
 * Measuring rooflines from a satellite view and pricing the lights.
 *
 * A satellite photo is taken from straight above, so anything that slopes looks shorter than it is. Level runs
 * (eaves, ridges, walkways) are measured as drawn; sloped runs are corrected with the roof pitch; arches use their
 * width and height; vertical runs can't be seen from above and are typed in.
 */

export const RUN_TYPES = ["eave", "ridge", "rake", "hip", "arch", "vertical", "ground", "tree", "bush", "wreath"] as const;
export type RunType = (typeof RUN_TYPES)[number];

export const RUN_LABEL: Record<RunType, string> = {
  eave: "Eaves & gutter lines",
  ridge: "Ridges",
  rake: "Peaks (sloped gable edges)",
  hip: "Hips & valleys",
  arch: "Arches",
  vertical: "Corners & columns",
  ground: "Walkways & driveways",
  tree: "Trees",
  bush: "Bushes",
  wreath: "Wreaths & garland",
};

/** How each run is entered: traced on the map, two points plus a height, a typed height, or a count. */
export const RUN_INPUT: Record<RunType, "trace" | "arch" | "height" | "tree" | "count"> = {
  eave: "trace",
  ridge: "trace",
  rake: "trace",
  hip: "trace",
  ground: "trace",
  arch: "arch",
  vertical: "height",
  tree: "tree",
  bush: "count",
  wreath: "count",
};

/** Runs that follow the roof: these get the extra charge for 2+ storey homes. */
export const ROOF_RUNS: readonly RunType[] = ["eave", "ridge", "rake", "hip", "arch", "vertical"];
/** Runs priced per item rather than per foot. */
export const COUNT_RUNS: readonly RunType[] = ["bush", "wreath"];

export const PITCHES = [0, 3, 4, 5, 6, 7, 8, 9, 10, 12] as const;
export const DEFAULT_PITCH = 6;
/** Pitches from here up count as steep. */
export const STEEP_PITCH = 8;
export const FEET_PER_STOREY = 10;

export type LatLng = [number, number];

export type Run = {
  id: string;
  type: RunType;
  /** Points traced on the map, in order. For an arch, its two ends. */
  points: LatLng[];
  /** Rise in inches per 12 inches of run, for rakes and hips. */
  pitch?: number;
  /** Arch rise, vertical run height or tree height, in feet. */
  heightFt?: number;
  /** How many: vertical runs, trees, bushes, wreaths. */
  count?: number;
  /** Arch width when it isn't traced. */
  widthFt?: number;
  /** Tree wrap: trunk only, or trunk and canopy. */
  wrap?: "trunk" | "canopy";
  note?: string;
};

const EARTH_RADIUS_M = 6_371_008.8;
const FT_PER_M = 3.280839895;
const rad = (d: number) => (d * Math.PI) / 180;

/** Distance along the earth's surface between two points, in feet (haversine; the same result as Google's computeLength). */
export function distanceFt(a: LatLng, b: LatLng) {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h))) * FT_PER_M;
}

/** Length of a traced line as seen from above, in feet. */
export function planLengthFt(points: readonly LatLng[]) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distanceFt(points[i - 1], points[i]);
  return total;
}

/** A sloped gable edge is longer than it looks from above: × √(1 + (pitch ÷ 12)²). 6/12 → 1.118. */
export function rakeFactor(pitch: number) {
  return Math.sqrt(1 + (pitch / 12) ** 2);
}

/** A hip or valley runs diagonally across two slopes: × √(1 + (pitch ÷ 12)² ÷ 2). 6/12 → 1.061. */
export function hipFactor(pitch: number) {
  return Math.sqrt(1 + (pitch / 12) ** 2 / 2);
}

/**
 * Length of a circular arch from its width (chord) and height (rise). r = (c²/4 + h²) ÷ 2h, θ = 2·asin(c ÷ 2r),
 * length = r·θ. Works for anything from a gentle curve to a half circle (h = c/2 → π·c/2).
 */
export function archLengthFt(widthFt: number, heightFt: number) {
  if (widthFt <= 0) return 0;
  if (heightFt <= 0) return widthFt;
  const h = Math.min(heightFt, widthFt / 2);
  const r = (widthFt ** 2 / 4 + h ** 2) / (2 * h);
  const theta = 2 * Math.asin(Math.min(1, widthFt / (2 * r)));
  return r * theta;
}

/** Feet of lights a tree takes: trunk wraps are about 1.5× the height, a canopy wrap about 4×. */
export function treeFeet(heightFt: number, wrap: Run["wrap"] = "trunk") {
  return heightFt * (wrap === "canopy" ? 4 : 1.5);
}

/** The true length of one run in feet (or the number of items for bushes and wreaths). */
export function runAmount(run: Run): number {
  const count = Math.max(1, Math.round(run.count ?? 1));
  switch (run.type) {
    case "eave":
    case "ridge":
    case "ground":
      return planLengthFt(run.points);
    case "rake":
      return planLengthFt(run.points) * rakeFactor(run.pitch ?? DEFAULT_PITCH);
    case "hip":
      return planLengthFt(run.points) * hipFactor(run.pitch ?? DEFAULT_PITCH);
    case "arch": {
      const width = run.points.length >= 2 ? planLengthFt(run.points) : (run.widthFt ?? 0);
      return archLengthFt(width, run.heightFt ?? 0);
    }
    case "vertical":
      return (run.heightFt ?? FEET_PER_STOREY) * count;
    case "tree":
      return treeFeet(run.heightFt ?? 0, run.wrap) * count;
    case "bush":
    case "wreath":
      return count;
  }
}

export const LIGHT_PRODUCTS = ["seasonal", "permanent"] as const;
export type LightProduct = (typeof LIGHT_PRODUCTS)[number];
export const PRODUCT_LABEL: Record<LightProduct, string> = { seasonal: "Seasonal lights", permanent: "Permanent lights" };

/** Prices per foot (cents) for each run type, or per item for bushes and wreaths. */
export type RunPrices = Record<RunType, number>;

export type LightingPrices = {
  seasonal: RunPrices;
  permanent: RunPrices;
  /** Extra % on roof runs for homes of 2 or more storeys. */
  storeyExtraPct: number;
  /** Extra % on runs with a pitch of 8/12 or more. */
  steepExtraPct: number;
  /** Extra footage added for corners, clips and drops. */
  wastePct: number;
  /** Lowest price for a job, in cents. */
  minimumCents: number;
};

export const DEFAULT_LIGHTING_PRICES: LightingPrices = {
  seasonal: { eave: 0, ridge: 0, rake: 0, hip: 0, arch: 0, vertical: 0, ground: 0, tree: 0, bush: 0, wreath: 0 },
  permanent: { eave: 0, ridge: 0, rake: 0, hip: 0, arch: 0, vertical: 0, ground: 0, tree: 0, bush: 0, wreath: 0 },
  storeyExtraPct: 15,
  steepExtraPct: 20,
  wastePct: 5,
  minimumCents: 0,
};

export function lightingPrices(saved?: Partial<LightingPrices> | null): LightingPrices {
  return {
    ...DEFAULT_LIGHTING_PRICES,
    ...saved,
    seasonal: { ...DEFAULT_LIGHTING_PRICES.seasonal, ...saved?.seasonal },
    permanent: { ...DEFAULT_LIGHTING_PRICES.permanent, ...saved?.permanent },
  };
}

/** True once the business has set at least one price per foot. */
export const lightingPriced = (p?: Partial<LightingPrices> | null) => !!p && LIGHT_PRODUCTS.some((k) => Object.values(p[k] ?? {}).some((v) => (v ?? 0) > 0));

export type QuoteLine = { type: RunType; label: string; amount: number; unit: "ft" | "each"; unitCents: number; totalCents: number };

export type LightingQuote = {
  lines: QuoteLine[];
  /** Total feet of lights (with the waste allowance), for loading the truck. */
  feet: number;
  subtotalCents: number;
  /** Added to reach the minimum job price. */
  minimumTopUpCents: number;
  totalCents: number;
};

/**
 * Prices a set of runs. Footage gets the waste allowance; roof runs on 2+ storey homes and steep runs get their
 * extra charges; each run type becomes one quote line, rounded up to whole feet.
 */
export function priceRuns(runs: readonly Run[], product: LightProduct, prices: LightingPrices, storeys = 1): LightingQuote {
  const rates = prices[product];
  const byType = new Map<RunType, { amount: number; cents: number }>();
  let feet = 0;
  for (const r of runs) {
    const raw = runAmount(r);
    if (!(raw > 0)) continue;
    const isCount = COUNT_RUNS.includes(r.type);
    const amount = isCount ? raw : raw * (1 + prices.wastePct / 100);
    if (!isCount) feet += amount;
    let extra = 1;
    if (storeys >= 2 && ROOF_RUNS.includes(r.type)) extra += prices.storeyExtraPct / 100;
    if ((r.type === "rake" || r.type === "hip") && (r.pitch ?? DEFAULT_PITCH) >= STEEP_PITCH) extra += prices.steepExtraPct / 100;
    const cur = byType.get(r.type) ?? { amount: 0, cents: 0 };
    cur.amount += amount;
    cur.cents += amount * rates[r.type] * extra;
    byType.set(r.type, cur);
  }
  const lines: QuoteLine[] = RUN_TYPES.filter((t) => byType.has(t)).map((t) => {
    const { amount, cents } = byType.get(t)!;
    const isCount = COUNT_RUNS.includes(t);
    const qty = isCount ? Math.round(amount) : Math.ceil(amount - 0.01);
    // Round up to whole feet, ignoring hundredths left over from the map math. One price per unit on the quote: the
    // average rate after extras, applied to the rounded footage.
    const unitCents = Math.round(cents / amount);
    return { type: t, label: RUN_LABEL[t], amount: qty, unit: isCount ? "each" : "ft", unitCents, totalCents: unitCents * qty };
  });
  const subtotalCents = lines.reduce((s, l) => s + l.totalCents, 0);
  const minimumTopUpCents = subtotalCents > 0 ? Math.max(0, prices.minimumCents - subtotalCents) : 0;
  return { lines, feet: Math.ceil(feet - 0.01), subtotalCents, minimumTopUpCents, totalCents: subtotalCents + minimumTopUpCents };
}

/** Very rough tiles a map view loads at house zoom; used to stay inside the imagery free allowance. */
export const TILES_PER_MAP_VIEW = 60;

// ---------- seasons, installs and takedowns ----------

/** A holiday season runs from summer to summer: lights put up in Nov 2026 and taken down in Jan 2027 are season 2026. */
export function seasonOf(isoDate: string) {
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  return m <= 6 ? y - 1 : y;
}
export const seasonLabel = (season: number) => `${season}–${String((season + 1) % 100).padStart(2, "0")}`;

export const INSTALL_SERVICES = { seasonal: "Christmas Lights", permanent: "Permanent Lighting Install" } as const;
export const TAKEDOWN_SERVICE = "Christmas Light Takedown";

export const LIGHT_OWNERSHIP = ["rented", "customer_owned"] as const;
export type LightOwnership = (typeof LIGHT_OWNERSHIP)[number];
export const OWNERSHIP_LABEL: Record<LightOwnership, string> = { rented: "Our lights (rented)", customer_owned: "Customer's lights" };

export type InstallStatus = "planned" | "installed" | "takedown_booked" | "taken_down" | "permanent";
export const INSTALL_STATUS_LABEL: Record<InstallStatus, string> = {
  planned: "Install booked",
  installed: "Up, takedown needed",
  takedown_booked: "Takedown booked",
  taken_down: "Taken down",
  permanent: "Permanent",
};

/** Where an install stands from its two jobs. */
export function installStatus(kind: string, install: { status: string } | null, takedown: { status: string; startsAt: string | Date | null } | null): InstallStatus {
  if (kind === "permanent") return "permanent";
  if (takedown?.status === "completed") return "taken_down";
  if (takedown && takedown.status !== "cancelled") return "takedown_booked";
  if (install?.status === "completed") return "installed";
  return "planned";
}

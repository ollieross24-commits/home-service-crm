import "server-only";
import { COMMON_SERVICES, DEFAULT_SERVICES, tradeOfService } from "@/lib/onboarding";
import { INDUSTRY_KEYS, SERVICE_TRADES, isServiceBusiness, type ServiceTrade } from "@/lib/industries";
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { checklistTemplates, jobIndicators, leadSources, leadStages, outboundScripts, serviceCategories, services } from "@/server/db/schema";
import { STARTER_SCRIPTS } from "@/lib/outbound";
import { defaultPipeline } from "@/server/domain/outbound/deals";

export const DEFAULT_LEAD_SOURCES = [
  ["door_knock", "Door Knock"],
  ["map", "Map"],
  ["import", "Import"],
  ["referral", "Referral"],
  ["google", "Google"],
  ["website", "Website"],
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["yelp", "Yelp"],
  ["angi", "Angi"],
  ["qr", "QR code"],
  ["repeat", "Repeat customer"],
] as const;

export const DEFAULT_LEAD_STAGES = [
  { name: "New", kind: "open", color: "#3b82f6" },
  { name: "Contacted", kind: "open", color: "#8b5cf6" },
  { name: "Quoted", kind: "open", color: "#f59e0b" },
  { name: "Follow up", kind: "open", color: "#ec4899" },
  { name: "Won", kind: "won", color: "#16a34a" },
  { name: "Lost", kind: "lost", color: "#64748b" },
] as const;

/** Vending pipelines track locations (future hosts) rather than homeowners. */
export const VENDING_LEAD_STAGES = [
  { name: "New location", kind: "open", color: "#3b82f6" },
  { name: "Contacted", kind: "open", color: "#8b5cf6" },
  { name: "Site visit", kind: "open", color: "#f59e0b" },
  { name: "Proposal sent", kind: "open", color: "#ec4899" },
  { name: "Placed", kind: "won", color: "#16a34a" },
  { name: "Lost", kind: "lost", color: "#64748b" },
] as const;

/** Sensible starting data for a new business. Everything is editable afterwards. */
export async function seedOrgDefaults(tx: Tx, organizationId: string, industries: readonly string[] = ["exterior_cleaning"], pickedServices?: readonly string[]) {
  const service = isServiceBusiness(industries);
  const vending = industries.includes("vending");
  await tx.insert(leadSources).values(DEFAULT_LEAD_SOURCES.map(([key, name], i) => ({ organizationId, key, name, isSystem: true, sortOrder: i })));
  await tx.insert(leadStages).values((service ? DEFAULT_LEAD_STAGES : VENDING_LEAD_STAGES).map((s, i) => ({ organizationId, ...s, sortOrder: i })));
  if (vending) await seedVendingServices(tx, organizationId);
  if (industries.includes("agency")) await defaultPipeline(tx, organizationId);
  if (industries.includes("agency")) await tx.insert(outboundScripts).values(STARTER_SCRIPTS.map((x, i) => ({ organizationId, ...x, sortOrder: i })));
  if (!service) return;
  const picked = pickedServices ?? [];
  const trades = SERVICE_TRADES.filter((t) => tradesFor(industries, picked).includes(t));
  if (!trades.length) trades.push("exterior_cleaning");
  // A trade with nothing picked gets its common services. Picked services keep the order they were offered in.
  for (const t of trades) await seedTrade(tx, organizationId, t, picked.filter((n) => tradeOfService(n) === t), picked);
  await seedServiceIndicators(tx, organizationId);
}

/** The trades a business runs once the services it picked are counted (picking "Bin Cleaning" means it cleans bins). */
export function tradesFor(industries: readonly string[], services: readonly string[] = []) {
  const set = new Set<string>(industries);
  for (const s of services) {
    const t = tradeOfService(s);
    if (t) set.add(t);
  }
  return INDUSTRY_KEYS.filter((k) => set.has(k));
}

/** A trade's price-book category, services and checklists. Runs once: switching a trade on again keeps what's there. */
export async function seedTrade(tx: Tx, organizationId: string, trade: ServiceTrade, names?: readonly string[], order?: readonly string[]) {
  const catName = TRADE_CATEGORY[trade];
  const [has] = await tx.select({ id: serviceCategories.id }).from(serviceCategories).where(and(eq(serviceCategories.organizationId, organizationId), eq(serviceCategories.name, catName)));
  if (has) return;
  const list = names?.length ? names : trade === "exterior_cleaning" ? DEFAULT_SERVICES : COMMON_SERVICES[trade];
  const [cat] = await tx.insert(serviceCategories).values({ organizationId, name: catName, sortOrder: SERVICE_TRADES.indexOf(trade) }).returning({ id: serviceCategories.id });
  const svc = await tx
    .insert(services)
    .values(
      list.map((name, i) => {
        const look = SERVICE_LOOKS[name] ?? { minutes: 120, color: "#14b8a6" };
        const pos = order?.indexOf(name) ?? -1;
        return { organizationId, categoryId: cat.id, name, unit: look.unit ?? ("flat" as const), defaultPriceCents: look.priceCents ?? 0, defaultDurationMinutes: look.minutes, color: look.color, sortOrder: pos >= 0 ? pos : 100 * SERVICE_TRADES.indexOf(trade) + i };
      }),
    )
    .returning({ id: services.id, name: services.name });
  const lists = TRADE_CHECKLISTS[trade] ?? [];
  for (const c of lists) {
    const s = svc.find((x) => x.name === c.service);
    if (s) await tx.insert(checklistTemplates).values({ organizationId, name: c.name, serviceId: s.id, items: c.items });
  }
}

export async function seedServiceIndicators(tx: Tx, organizationId: string) {
  const [has] = await tx.select({ id: jobIndicators.id }).from(jobIndicators).where(eq(jobIndicators.organizationId, organizationId)).limit(1);
  if (has) return;
  await tx.insert(jobIndicators).values([
    { organizationId, name: "Gate code", color: "#f59e0b", sortOrder: 0 },
    { organizationId, name: "Dog on property", color: "#ef4444", sortOrder: 1 },
    { organizationId, name: "Call before arrival", color: "#3b82f6", sortOrder: 2 },
  ]);
}

const TRADE_CATEGORY: Record<ServiceTrade, string> = {
  exterior_cleaning: "Exterior cleaning",
  holiday_lighting: "Holiday lighting",
  bin_cleaning: "Bin cleaning",
  car_detailing: "Car detailing",
  snow_clearing: "Snow clearing",
};

const TRADE_CHECKLISTS: Partial<Record<ServiceTrade, { name: string; service: string; items: string[] }[]>> = {
  exterior_cleaning: [{ name: "Window cleaning", service: "Window Cleaning", items: ["Before photos", "Remove and clean screens", "Clean exterior glass", "Wipe sills and frames", "Reinstall screens", "After photos", "Walk-through with customer"] }],
  holiday_lighting: [
    { name: "Light install", service: "Christmas Lights", items: ["Check the mockup and runs", "Test every strand before it goes up", "Clips every 12 inches", "Timer set and tested", "Photos at dusk", "Show the customer the timer"] },
    { name: "Light takedown", service: "Christmas Light Takedown", items: ["Unplug and remove timer", "Take down and coil each run", "Label bins with customer and run", "Note dead strands", "Offer next season's booking"] },
  ],
  bin_cleaning: [{ name: "Bin clean", service: "Bin Cleaning", items: ["Bins out? (photo if not)", "Wash and sanitize", "Deodorize", "Return bins to their spot", "After photo"] }],
  snow_clearing: [{ name: "Walkway clear", service: "Walkway Snow Clearing", items: ["Before photo", "Clear walkway to the width asked for", "Clear steps and porch", "Salt or sand if needed", "After photo"] }],
  car_detailing: [{ name: "Vehicle check-in", service: "Full Detail", items: ["Walk-around photos", "Mark existing damage", "Remove personal items", "Customer signs check-in", "After photos"] }],
};

/** Price-book items for selling and servicing machines. Safe to call once when vending is switched on. */
export async function seedVendingServices(tx: Tx, organizationId: string) {
  const [has] = await tx.select({ id: serviceCategories.id }).from(serviceCategories).where(and(eq(serviceCategories.organizationId, organizationId), eq(serviceCategories.name, "Vending")));
  if (has) return;
  {
    const [vc] = await tx.insert(serviceCategories).values({ organizationId, name: "Vending" }).returning({ id: serviceCategories.id });
    await tx.insert(services).values([
      { organizationId, categoryId: vc.id, name: "Vending machine sale", unit: "each" as const, defaultPriceCents: 0, defaultDurationMinutes: 60, color: "#0ea5e9", sortOrder: 10 },
      { organizationId, categoryId: vc.id, name: "Delivery & installation", unit: "flat" as const, defaultPriceCents: 0, defaultDurationMinutes: 120, color: "#22c55e", sortOrder: 11 },
      { organizationId, categoryId: vc.id, name: "Machine service call", unit: "flat" as const, defaultPriceCents: 0, defaultDurationMinutes: 60, color: "#f59e0b", sortOrder: 12 },
    ]);
  }
}

const SERVICE_LOOKS: Record<string, { minutes: number; color: string; priceCents?: number; unit?: "flat" | "each" | "linear_ft" }> = {
  "Window Cleaning": { minutes: 120, color: "#3b82f6", priceCents: 25000 },
  "Pressure Washing": { minutes: 120, color: "#14b8a6" },
  "Gutter Cleaning": { minutes: 90, color: "#a855f7" },
  "Soft Wash": { minutes: 180, color: "#f97316" },
  "House Washing": { minutes: 150, color: "#0ea5e9" },
  "Roof Cleaning": { minutes: 240, color: "#64748b" },
  "Solar Panel Cleaning": { minutes: 90, color: "#eab308" },
  "Christmas Lights": { minutes: 180, color: "#ef4444", unit: "linear_ft" },
  "Christmas Light Takedown": { minutes: 120, color: "#b91c1c" },
  "Permanent Lighting Install": { minutes: 480, color: "#8b5cf6", unit: "linear_ft" },
  "Lighting Service Call": { minutes: 60, color: "#f59e0b" },
  "Bin Cleaning": { minutes: 10, color: "#16a34a", priceCents: 1500, unit: "each" },
  "Extra Bin": { minutes: 5, color: "#22c55e", priceCents: 500, unit: "each" },
  "Bin Pad Cleaning": { minutes: 15, color: "#65a30d" },
  "Full Detail": { minutes: 240, color: "#0ea5e9" },
  "Interior Detail": { minutes: 150, color: "#6366f1" },
  "Exterior Detail": { minutes: 120, color: "#06b6d4" },
  "Maintenance Wash": { minutes: 60, color: "#14b8a6" },
  "Ceramic Coating": { minutes: 480, color: "#a855f7" },
};

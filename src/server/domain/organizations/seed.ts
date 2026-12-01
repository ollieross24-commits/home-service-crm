import "server-only";
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { checklistTemplates, jobIndicators, leadSources, leadStages, serviceCategories, services } from "@/server/db/schema";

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
export async function seedOrgDefaults(tx: Tx, organizationId: string, industries: readonly string[] = ["exterior_cleaning"]) {
  const cleaning = industries.includes("exterior_cleaning");
  const vending = industries.includes("vending");
  await tx.insert(leadSources).values(DEFAULT_LEAD_SOURCES.map(([key, name], i) => ({ organizationId, key, name, isSystem: true, sortOrder: i })));
  await tx.insert(leadStages).values((cleaning ? DEFAULT_LEAD_STAGES : VENDING_LEAD_STAGES).map((s, i) => ({ organizationId, ...s, sortOrder: i })));
  if (vending) await seedVendingServices(tx, organizationId);
  if (!cleaning) return;
  await seedCleaningDefaults(tx, organizationId);
}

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

async function seedCleaningDefaults(tx: Tx, organizationId: string) {
  const [cat] = await tx.insert(serviceCategories).values({ organizationId, name: "Exterior cleaning" }).returning({ id: serviceCategories.id });
  const svc = await tx
    .insert(services)
    .values([
      { organizationId, categoryId: cat.id, name: "Window Cleaning", unit: "flat" as const, defaultPriceCents: 25000, defaultDurationMinutes: 120, color: "#3b82f6", sortOrder: 0 },
      { organizationId, categoryId: cat.id, name: "Pressure Washing", unit: "flat" as const, defaultPriceCents: 0, defaultDurationMinutes: 120, color: "#14b8a6", sortOrder: 1 },
      { organizationId, categoryId: cat.id, name: "Gutter Cleaning", unit: "flat" as const, defaultPriceCents: 0, defaultDurationMinutes: 90, color: "#a855f7", sortOrder: 2 },
      { organizationId, categoryId: cat.id, name: "Soft Wash", unit: "flat" as const, defaultPriceCents: 0, defaultDurationMinutes: 180, color: "#f97316", sortOrder: 3 },
    ])
    .returning({ id: services.id, name: services.name });
  const windows = svc.find((s) => s.name === "Window Cleaning");
  await tx.insert(checklistTemplates).values({
    organizationId,
    name: "Window cleaning",
    serviceId: windows?.id ?? null,
    items: ["Before photos", "Remove and clean screens", "Clean exterior glass", "Wipe sills and frames", "Reinstall screens", "After photos", "Walk-through with customer"],
  });
  await tx.insert(jobIndicators).values([
    { organizationId, name: "Gate code", color: "#f59e0b", sortOrder: 0 },
    { organizationId, name: "Dog on property", color: "#ef4444", sortOrder: 1 },
    { organizationId, name: "Call before arrival", color: "#3b82f6", sortOrder: 2 },
  ]);
}

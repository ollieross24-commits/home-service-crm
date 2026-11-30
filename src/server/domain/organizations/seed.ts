import "server-only";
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

/** Sensible starting data for a new business. Everything is editable afterwards. */
export async function seedOrgDefaults(tx: Tx, organizationId: string) {
  await tx.insert(leadSources).values(DEFAULT_LEAD_SOURCES.map(([key, name], i) => ({ organizationId, key, name, isSystem: true, sortOrder: i })));
  await tx.insert(leadStages).values(DEFAULT_LEAD_STAGES.map((s, i) => ({ organizationId, ...s, sortOrder: i })));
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

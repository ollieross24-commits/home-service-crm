import "server-only";
import { z } from "zod";
import { and, asc, desc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { machineReports, machineSlots, organizations, vendingMachines, vendingProducts, vendingSites } from "@/server/db/schema";
import { rateLimit } from "@/server/security/rate-limit";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import type { Result } from "../_core/errors";
import { notFound } from "../_core/errors";
import { optEmail, optMoneyInput, optText } from "../_core/schemas";
import { notifyMembersWithPermission } from "../notifications";
import { appUrl } from "@/lib/app-url";

export const REPORT_KINDS = [
  ["out_of_stock", "Something is sold out"],
  ["lost_money", "It took my money / didn't vend"],
  ["card_reader", "Card or tap payment isn't working"],
  ["not_working", "Machine isn't working"],
  ["rental_issue", "Problem renting or returning"],
  ["damaged", "Machine is damaged"],
  ["request", "Product request"],
  ["other", "Something else"],
] as const;

export function machinePublicUrl(token: string) {
  return `${appUrl()}/m/${token}`;
}

/** What the public sees when they scan a machine's QR sticker. */
export async function getPublicMachine(token: string) {
  const db = systemDb();
  const [row] = await db
    .select({ m: vendingMachines, site: vendingSites.name, orgName: organizations.name, orgPhone: organizations.phone })
    .from(vendingMachines)
    .innerJoin(organizations, eq(organizations.id, vendingMachines.organizationId))
    .leftJoin(vendingSites, eq(vendingSites.id, vendingMachines.siteId))
    .where(eq(vendingMachines.publicToken, token));
  if (!row || row.m.status === "sold" || row.m.status === "retired") return null;
  const slots = await db.select({ code: machineSlots.code, productId: machineSlots.productId, name: vendingProducts.name }).from(machineSlots).leftJoin(vendingProducts, eq(vendingProducts.id, machineSlots.productId)).where(eq(machineSlots.machineId, row.m.id)).orderBy(asc(machineSlots.sortOrder));
  return { code: row.m.code, name: row.m.name, kind: row.m.kind, site: row.site, orgName: row.orgName, orgPhone: row.orgPhone, products: slots.filter((s) => s.productId).map((s) => ({ slotCode: s.code, productId: s.productId!, name: s.name ?? "" })) };
}

const reportInput = z.object({
  kind: z.enum(REPORT_KINDS.map((k) => k[0]) as [string, ...string[]]),
  slotCode: optText(10),
  message: optText(1000),
  contactName: optText(120),
  contactPhone: optText(40),
  contactEmail: optEmail,
  refundRequested: z.union([z.boolean(), z.literal("on"), z.literal("")]).optional().transform((v) => v === true || v === "on"),
  amount: optMoneyInput,
  website: z.string().optional(), // honeypot
});

export async function submitMachineReport(token: string, raw: unknown, meta: { ip: string | null }): Promise<Result<{ ok: true }>> {
  const parsed = reportInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: { code: "VALIDATION", message: "Please check the form.", fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), [i.message]])) } };
  const v = parsed.data;
  if (v.website) return { ok: true, data: { ok: true } };
  if (v.refundRequested && !v.contactPhone && !v.contactEmail) return { ok: false, error: { code: "VALIDATION", message: "Leave a phone number or email so we can refund you.", fieldErrors: { contactPhone: ["Needed for a refund"] } } };
  if (!(await rateLimit(`machine-report:${meta.ip ?? "unknown"}`, 6, 3600))) return { ok: false, error: { code: "PRECONDITION", message: "Too many reports from this device. Please try again later." } };
  const db = systemDb();
  const [m] = await db.select().from(vendingMachines).where(eq(vendingMachines.publicToken, token));
  if (!m || m.status === "sold" || m.status === "retired") return { ok: false, error: { code: "NOT_FOUND", message: "This machine isn't accepting reports." } };
  let productId: string | null = null;
  if (v.slotCode) {
    const [s] = await db.select({ productId: machineSlots.productId }).from(machineSlots).where(and(eq(machineSlots.machineId, m.id), eq(machineSlots.code, v.slotCode.toUpperCase())));
    productId = s?.productId ?? null;
  }
  const [r] = await db
    .insert(machineReports)
    .values({ organizationId: m.organizationId, machineId: m.id, kind: v.kind as never, productId, slotCode: v.slotCode?.toUpperCase() ?? null, message: v.message, contactName: v.contactName, contactPhone: v.contactPhone, contactEmail: v.contactEmail, refundRequested: v.refundRequested, amountCents: v.amount ?? null })
    .returning({ id: machineReports.id });
  const label = REPORT_KINDS.find((k) => k[0] === v.kind)![1];
  await notifyMembersWithPermission(m.organizationId, "vending.service", { type: "vending.report", title: `${m.code}: ${label}`, body: [v.slotCode && `Slot ${v.slotCode.toUpperCase()}`, v.message, v.refundRequested && "Refund requested"].filter(Boolean).join(" · ") || undefined, link: `/vending/machines/${m.id}` });
  void r;
  return { ok: true, data: { ok: true } };
}

export async function listOpenReports(actor: Actor) {
  return query(actor, "vending.view", (tx) =>
    tx
      .select({ r: machineReports, code: vendingMachines.code, machineName: vendingMachines.name, product: vendingProducts.name })
      .from(machineReports)
      .innerJoin(vendingMachines, eq(vendingMachines.id, machineReports.machineId))
      .leftJoin(vendingProducts, eq(vendingProducts.id, machineReports.productId))
      .where(and(eq(machineReports.organizationId, actor.organizationId), eq(machineReports.status, "open")))
      .orderBy(desc(machineReports.createdAt)),
  );
}

export const resolveReport = defineCommand({
  name: "vending.resolveReport",
  permission: "vending.service",
  input: z.object({ id: z.uuid(), resolution: optText(1000) }),
  run: async ({ tx, actor }, input) => {
    const [r] = await tx.update(machineReports).set({ status: "resolved", resolution: input.resolution ?? "Resolved", resolvedBy: actor.userId, resolvedAt: new Date() }).where(and(eq(machineReports.id, input.id), eq(machineReports.organizationId, actor.organizationId))).returning({ id: machineReports.id });
    if (!r) throw notFound("Report");
  },
});

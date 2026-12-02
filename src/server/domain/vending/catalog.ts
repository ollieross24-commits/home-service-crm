import "server-only";
import { q } from "@/server/db/qualified";
import { z } from "zod";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { customers, machineReports, machineSlots, machineVisits, stockMoves, taxRates, vendingMachines, vendingProducts, vendingSites } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { toE164 } from "@/lib/phone";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { moneyInput, optEmail, optMoneyInput, optText, uuidOrNull } from "../_core/schemas";
import { nextNumber } from "../_core/sequences";

export const MACHINE_KINDS = ["snack", "drink", "combo", "coffee", "fresh_food", "rental_kiosk", "other"] as const;

/** Vending sales aren't split for tax automatically (tax is up to the business), so no tax portion is taken out. */
export async function vendingTaxBps(_tx: Tx, _organizationId: string) {
  return 0;
}
/** Tax portion of a tax-included amount. */
export const includedTax = (gross: number, bps: number) => (bps > 0 ? Math.round(gross - gross / (1 + bps / 10000)) : 0);

// ---------- Sites (locations & hosts) ----------

const siteInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name the location").max(120),
  hostCustomerId: uuidOrNull,
  addressLine1: optText(200),
  city: optText(80),
  province: optText(2),
  postalCode: optText(10),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
  contactName: optText(120),
  contactPhone: optText(40),
  contactEmail: optEmail,
  accessNotes: optText(1000),
  status: z.enum(["prospect", "active", "removed"]).default("active"),
  commissionType: z.enum(["none", "percent_gross", "percent_net", "flat_monthly"]).default("none"),
  commissionPercent: z.coerce.number().min(0).max(100).optional().nullable(),
  flatMonthly: optMoneyInput,
  notes: optText(2000),
});

export const saveSite = defineCommand({
  name: "vending.saveSite",
  permission: "vending.manage",
  input: siteInput,
  run: async ({ tx, actor, emit }, input) => {
    if (input.hostCustomerId) {
      const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, input.hostCustomerId), eq(customers.organizationId, actor.organizationId)));
      if (!c) throw invalid("Choose a host from your customers");
    }
    if (input.commissionType.startsWith("percent") && !input.commissionPercent) throw invalid("Enter the host's percentage", { commissionPercent: ["Enter a percentage"] });
    if (input.commissionType === "flat_monthly" && !input.flatMonthly) throw invalid("Enter the monthly amount", { flatMonthly: ["Enter an amount"] });
    const { id, commissionPercent, flatMonthly, ...rest } = input;
    const values = { ...rest, contactPhone: rest.contactPhone ? (toE164(rest.contactPhone) ?? rest.contactPhone) : null, commissionBps: Math.round((commissionPercent ?? 0) * 100), flatMonthlyCents: flatMonthly ?? 0 };
    if (id) {
      const [s] = await tx.update(vendingSites).set(values).where(and(eq(vendingSites.id, id), eq(vendingSites.organizationId, actor.organizationId))).returning({ id: vendingSites.id });
      if (!s) throw notFound("Location");
      return s;
    }
    const [s] = await tx.insert(vendingSites).values({ organizationId: actor.organizationId, ...values }).returning({ id: vendingSites.id });
    await emit({ type: "vending.site_created", entityType: "vending_site", entityId: s.id });
    return s;
  },
});

export async function listSites(actor: Actor) {
  return query(actor, "vending.view", (tx) =>
    tx
      .select({
        s: vendingSites,
        hostName: customers.displayName,
        machines: sql<number>`(select count(*)::int from vending_machines m where m.site_id = ${q(vendingSites.id)} and m.status in ('deployed','maintenance'))`,
      })
      .from(vendingSites)
      .leftJoin(customers, eq(customers.id, vendingSites.hostCustomerId))
      .where(eq(vendingSites.organizationId, actor.organizationId))
      .orderBy(asc(vendingSites.status), asc(vendingSites.name)),
  );
}

export async function getSite(actor: Actor, id: string) {
  return query(actor, "vending.view", async (tx) => {
    const [row] = await tx.select({ s: vendingSites, hostName: customers.displayName }).from(vendingSites).leftJoin(customers, eq(customers.id, vendingSites.hostCustomerId)).where(and(eq(vendingSites.id, id), eq(vendingSites.organizationId, actor.organizationId)));
    if (!row) throw notFound("Location");
    const machines = await tx.select().from(vendingMachines).where(eq(vendingMachines.siteId, id)).orderBy(asc(vendingMachines.code));
    return { ...row, machines };
  });
}

// ---------- Machines ----------

const machineInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name the machine").max(120),
  kind: z.enum(MACHINE_KINDS),
  siteId: uuidOrNull,
  make: optText(80),
  model: optText(80),
  serial: optText(80),
  paymentProvider: optText(80),
  readerId: optText(120),
  rentalCapacity: z.coerce.number().int().min(0).max(1000).optional().nullable(),
  purchaseCost: optMoneyInput,
  purchasedOn: z.union([z.iso.date(), z.literal(""), z.null()]).optional().transform((v) => v || null),
  notes: optText(2000),
});

export const saveMachine = defineCommand({
  name: "vending.saveMachine",
  permission: "vending.manage",
  input: machineInput,
  run: async ({ tx, actor, emit }, input) => {
    if (input.siteId) {
      const [s] = await tx.select({ id: vendingSites.id }).from(vendingSites).where(and(eq(vendingSites.id, input.siteId), eq(vendingSites.organizationId, actor.organizationId)));
      if (!s) throw invalid("Choose a location");
    }
    if (input.readerId) {
      const [other] = await tx
        .select({ id: vendingMachines.id, name: vendingMachines.name })
        .from(vendingMachines)
        .where(and(eq(vendingMachines.organizationId, actor.organizationId), eq(vendingMachines.readerId, input.readerId)));
      if (other && other.id !== input.id) throw invalid(`That reader is already on ${other.name}.`, { readerId: [`Already on ${other.name}`] });
    }
    const { id, purchaseCost, ...rest } = input;
    const values = { ...rest, purchaseCostCents: purchaseCost ?? null };
    if (id) {
      const [cur] = await tx.select().from(vendingMachines).where(and(eq(vendingMachines.id, id), eq(vendingMachines.organizationId, actor.organizationId)));
      if (!cur) throw notFound("Machine");
      if (cur.status === "sold" && input.siteId !== cur.siteId) throw precondition("This machine was sold.");
      const status = cur.status === "sold" || cur.status === "retired" || cur.status === "maintenance" ? cur.status : input.siteId ? "deployed" : "in_storage";
      await tx.update(vendingMachines).set({ ...values, status, installedOn: input.siteId && input.siteId !== cur.siteId ? new Date().toISOString().slice(0, 10) : cur.installedOn }).where(eq(vendingMachines.id, id));
      if (input.siteId !== cur.siteId) await emit({ type: "vending.machine_moved", entityType: "vending_machine", entityId: id, payload: { from: cur.siteId, to: input.siteId } });
      return { id };
    }
    const n = await nextNumber(tx, actor.organizationId, "machine");
    const [m] = await tx
      .insert(vendingMachines)
      .values({ organizationId: actor.organizationId, ...values, code: `VM-${String(n).padStart(4, "0")}`, status: input.siteId ? "deployed" : "in_storage", installedOn: input.siteId ? new Date().toISOString().slice(0, 10) : null, publicToken: generateToken() })
      .returning({ id: vendingMachines.id });
    await emit({ type: "vending.machine_created", entityType: "vending_machine", entityId: m.id });
    return m;
  },
});

export const setMachineStatus = defineCommand({
  name: "vending.setMachineStatus",
  permission: "vending.manage",
  input: z.object({ id: z.uuid(), status: z.enum(["in_storage", "deployed", "maintenance", "retired"]) }),
  run: async ({ tx, actor }, input) => {
    const [m] = await tx.select().from(vendingMachines).where(and(eq(vendingMachines.id, input.id), eq(vendingMachines.organizationId, actor.organizationId)));
    if (!m) throw notFound("Machine");
    if (m.status === "sold") throw precondition("This machine was sold.");
    if (input.status === "deployed" && !m.siteId) throw precondition("Choose a location first.");
    await tx.update(vendingMachines).set({ status: input.status, ...(input.status === "in_storage" || input.status === "retired" ? { siteId: null } : {}) }).where(eq(vendingMachines.id, m.id));
  },
});

/** Replaces a machine's slot layout. Levels of slots that keep the same code and product are kept. */
export const saveSlots = defineCommand({
  name: "vending.saveSlots",
  permission: "vending.manage",
  input: z.object({
    machineId: z.uuid(),
    slots: z
      .array(z.object({ code: z.string().trim().toUpperCase().min(1).max(10), productId: uuidOrNull, capacity: z.coerce.number().int().min(1).max(500), price: optMoneyInput }))
      .max(200)
      .refine((s) => new Set(s.map((x) => x.code)).size === s.length, "Each slot code must be unique"),
  }),
  run: async ({ tx, actor }, input) => {
    const [m] = await tx.select().from(vendingMachines).where(and(eq(vendingMachines.id, input.machineId), eq(vendingMachines.organizationId, actor.organizationId)));
    if (!m) throw notFound("Machine");
    const pids = input.slots.map((s) => s.productId).filter(Boolean) as string[];
    if (pids.length) {
      const ok = await tx.select({ id: vendingProducts.id }).from(vendingProducts).where(and(inArray(vendingProducts.id, pids), eq(vendingProducts.organizationId, actor.organizationId)));
      if (new Set(ok.map((o) => o.id)).size !== new Set(pids).size) throw invalid("Unknown product");
    }
    const cur = await tx.select().from(machineSlots).where(eq(machineSlots.machineId, m.id));
    await tx.delete(machineSlots).where(eq(machineSlots.machineId, m.id));
    if (input.slots.length)
      await tx.insert(machineSlots).values(
        input.slots.map((s, i) => {
          const prev = cur.find((c) => c.code === s.code && c.productId === s.productId);
          return { organizationId: actor.organizationId, machineId: m.id, code: s.code, productId: s.productId, capacity: s.capacity, priceCents: s.price ?? null, currentLevel: Math.min(prev?.currentLevel ?? 0, s.capacity), sortOrder: i };
        }),
      );
  },
});

export async function listMachines(actor: Actor, f: { siteId?: string; status?: string } = {}) {
  return query(actor, "vending.view", (tx) =>
    tx
      .select({
        m: vendingMachines,
        siteName: vendingSites.name,
        lastVisit: sql<Date | null>`(select max(v.visited_at) from machine_visits v where v.machine_id = ${q(vendingMachines.id)})`,
        openReports: sql<number>`(select count(*)::int from machine_reports r where r.machine_id = ${q(vendingMachines.id)} and r.status = 'open')`,
        level: sql<number>`(select coalesce(sum(s.current_level),0)::int from machine_slots s where s.machine_id = ${q(vendingMachines.id)})`,
        capacity: sql<number>`(select coalesce(sum(s.capacity),0)::int from machine_slots s where s.machine_id = ${q(vendingMachines.id)})`,
      })
      .from(vendingMachines)
      .leftJoin(vendingSites, eq(vendingSites.id, vendingMachines.siteId))
      .where(and(eq(vendingMachines.organizationId, actor.organizationId), f.siteId ? eq(vendingMachines.siteId, f.siteId) : undefined, f.status ? eq(vendingMachines.status, f.status as never) : undefined))
      .orderBy(asc(vendingMachines.code)),
  );
}

export async function getMachine(actor: Actor, id: string) {
  return query(actor, "vending.view", async (tx) => {
    const [row] = await tx.select({ m: vendingMachines, site: vendingSites }).from(vendingMachines).leftJoin(vendingSites, eq(vendingSites.id, vendingMachines.siteId)).where(and(eq(vendingMachines.id, id), eq(vendingMachines.organizationId, actor.organizationId)));
    if (!row) throw notFound("Machine");
    const [slots, visits, reports] = await Promise.all([
      tx.select({ s: machineSlots, productName: vendingProducts.name, defaultPrice: vendingProducts.defaultPriceCents }).from(machineSlots).leftJoin(vendingProducts, eq(vendingProducts.id, machineSlots.productId)).where(eq(machineSlots.machineId, id)).orderBy(asc(machineSlots.sortOrder)),
      tx.select().from(machineVisits).where(eq(machineVisits.machineId, id)).orderBy(desc(machineVisits.visitedAt)).limit(30),
      tx.select().from(machineReports).where(eq(machineReports.machineId, id)).orderBy(desc(machineReports.createdAt)).limit(30),
    ]);
    return { ...row, slots, visits, reports };
  });
}

// ---------- Products & warehouse stock ----------

const productInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name the product").max(120),
  sku: optText(60),
  category: optText(60),
  unitCost: moneyInput,
  price: moneyInput,
  caseSize: z.coerce.number().int().min(1).max(1000).default(1),
  reorderPoint: z.coerce.number().int().min(0).max(100000).default(0),
  active: z.boolean().default(true),
});

export const saveProduct = defineCommand({
  name: "vending.saveProduct",
  permission: "vending.manage",
  input: productInput,
  run: async ({ tx, actor }, input) => {
    const { id, unitCost, price, ...rest } = input;
    const values = { ...rest, unitCostCents: unitCost, defaultPriceCents: price };
    if (id) {
      const [p] = await tx.update(vendingProducts).set(values).where(and(eq(vendingProducts.id, id), eq(vendingProducts.organizationId, actor.organizationId))).returning({ id: vendingProducts.id });
      if (!p) throw notFound("Product");
      return p;
    }
    const [p] = await tx.insert(vendingProducts).values({ organizationId: actor.organizationId, ...values }).returning({ id: vendingProducts.id });
    return p;
  },
});

export async function listProducts(actor: Actor, includeInactive = false) {
  return query(actor, "vending.view", (tx) =>
    tx
      .select({
        p: vendingProducts,
        onHand: sql<number>`(select coalesce(sum(qty),0)::int from stock_moves sm where sm.product_id = ${q(vendingProducts.id)})`,
        inMachines: sql<number>`(select coalesce(sum(current_level),0)::int from machine_slots s where s.product_id = ${q(vendingProducts.id)})`,
      })
      .from(vendingProducts)
      .where(and(eq(vendingProducts.organizationId, actor.organizationId), includeInactive ? undefined : eq(vendingProducts.active, true)))
      .orderBy(asc(vendingProducts.category), asc(vendingProducts.name)),
  );
}

/** Stock arriving at the warehouse (by the case or unit). Updates the product's unit cost to the latest price paid. */
export const receiveStock = defineCommand({
  name: "vending.receiveStock",
  permission: "vending.manage",
  input: z.object({ productId: z.uuid(), cases: z.coerce.number().int().min(0).default(0), units: z.coerce.number().int().min(0).default(0), costPerUnit: optMoneyInput, note: optText(300) }),
  run: async ({ tx, actor }, input) => {
    const [p] = await tx.select().from(vendingProducts).where(and(eq(vendingProducts.id, input.productId), eq(vendingProducts.organizationId, actor.organizationId)));
    if (!p) throw notFound("Product");
    const qty = input.cases * p.caseSize + input.units;
    if (qty <= 0) throw invalid("Enter how many came in", { units: ["Enter a quantity"] });
    const cost = input.costPerUnit ?? p.unitCostCents;
    await tx.insert(stockMoves).values({ organizationId: actor.organizationId, productId: p.id, qty, kind: "purchase", unitCostCents: cost, note: input.note, createdBy: actor.userId });
    if (input.costPerUnit != null) await tx.update(vendingProducts).set({ unitCostCents: input.costPerUnit }).where(eq(vendingProducts.id, p.id));
    return { qty };
  },
});

export const adjustStock = defineCommand({
  name: "vending.adjustStock",
  permission: "vending.manage",
  input: z.object({ productId: z.uuid(), countedOnHand: z.coerce.number().int().min(0), note: optText(300) }),
  run: async ({ tx, actor }, input) => {
    const [p] = await tx.select().from(vendingProducts).where(and(eq(vendingProducts.id, input.productId), eq(vendingProducts.organizationId, actor.organizationId)));
    if (!p) throw notFound("Product");
    const [{ onHand }] = await tx.select({ onHand: sql<number>`coalesce(sum(qty),0)::int` }).from(stockMoves).where(eq(stockMoves.productId, p.id));
    const diff = input.countedOnHand - onHand;
    if (diff !== 0) await tx.insert(stockMoves).values({ organizationId: actor.organizationId, productId: p.id, qty: diff, kind: "adjustment", note: input.note ?? "Stock count", createdBy: actor.userId });
    return { diff };
  },
});


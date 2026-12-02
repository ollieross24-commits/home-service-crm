import "server-only";
import { q } from "@/server/db/qualified";
import { z } from "zod";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { machineReports, machineRevenue, machineSlots, machineVisitLines, machineVisits, memberships, routeStops, stockMoves, user, vendingMachines, vendingProducts, vendingRoutes, vendingSites } from "@/server/db/schema";
import { fmtTz } from "@/lib/tz-input";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { optMoneyInput, optText, uuidOrNull } from "../_core/schemas";
import { post } from "../ledger";
import { includedTax, vendingTaxBps } from "./catalog";

const DAY = 86400_000;

async function machineFor(tx: Tx, actor: Actor, id: string) {
  const [m] = await tx.select().from(vendingMachines).where(and(eq(vendingMachines.id, id), eq(vendingMachines.organizationId, actor.organizationId)));
  if (!m) throw notFound("Machine");
  return m;
}

/** Books money a machine took in: Dr cash/bank (and fees), Cr sales (tax-included prices) and HST collected. */
export async function postRevenue(tx: Tx, actor: Pick<Actor, "organizationId" | "userId">, r: { id: string; date: string; channel: string; gross: number; fees: number; code: string }) {
  const bps = await vendingTaxBps(tx, actor.organizationId);
  const tax = includedTax(r.gross, bps);
  await post(tx, actor.organizationId, {
    date: r.date,
    memo: `${r.channel === "rental" ? "Rentals" : r.channel === "card" ? "Card sales" : "Cash collected"} · ${r.code}`,
    sourceType: "machine_revenue",
    sourceId: r.id,
    sourceEvent: "recorded",
    createdBy: actor.userId,
    lines: [
      { account: r.channel === "cash" ? "cash" : "bank", debit: r.gross - r.fees },
      { account: "fees", debit: r.fees },
      { account: "vending_sales", credit: r.gross - tax },
      { account: "hst_payable", credit: tax },
    ],
  });
}

// ---------- Restock / service visits ----------

const visitInput = z.object({
  machineId: z.uuid(),
  lines: z.array(z.object({ slotId: z.uuid(), counted: z.coerce.number().int().min(0), removed: z.coerce.number().int().min(0).default(0), added: z.coerce.number().int().min(0).default(0) })).max(200),
  cashCollected: optMoneyInput,
  notes: optText(2000),
  routeStopId: uuidOrNull,
  resolveReports: z.boolean().default(true),
});

/**
 * One restock stop. For each slot: sold since last visit = level left last time − counted now; then removed (expired)
 * units come out and added units go in (taken from warehouse stock). Cash collected is booked as revenue.
 */
export const recordVisit = defineCommand({
  name: "vending.recordVisit",
  permission: "vending.service",
  input: visitInput,
  run: async ({ tx, actor, emit }, input) => {
    const m = await machineFor(tx, actor, input.machineId);
    const slots = await tx.select({ s: machineSlots, p: vendingProducts }).from(machineSlots).leftJoin(vendingProducts, eq(vendingProducts.id, machineSlots.productId)).where(eq(machineSlots.machineId, m.id));
    const [prev] = await tx.select({ at: machineVisits.visitedAt }).from(machineVisits).where(eq(machineVisits.machineId, m.id)).orderBy(desc(machineVisits.visitedAt)).limit(1);
    const now = new Date();
    const lines = input.lines.map((l) => {
      const slot = slots.find((x) => x.s.id === l.slotId);
      if (!slot) throw invalid("A slot doesn't belong to this machine");
      if (l.removed > l.counted) throw invalid(`Slot ${slot.s.code}: can't remove more than is there`);
      const after = l.counted - l.removed + l.added;
      if (after > slot.s.capacity) throw invalid(`Slot ${slot.s.code} holds ${slot.s.capacity}; that would make ${after}`);
      const sold = Math.max(0, slot.s.currentLevel - l.counted);
      return { slot, ...l, after, sold, price: slot.s.priceCents ?? slot.p?.defaultPriceCents ?? 0, cost: slot.p?.unitCostCents ?? 0 };
    });
    const unitsSold = lines.reduce((s, l) => s + l.sold, 0);
    const expected = lines.reduce((s, l) => s + l.sold * l.price, 0);
    const cogs = lines.reduce((s, l) => s + l.sold * l.cost, 0);
    const [v] = await tx
      .insert(machineVisits)
      .values({ organizationId: actor.organizationId, machineId: m.id, siteId: m.siteId, userId: actor.userId, visitedAt: now, unitsSold, expectedSalesCents: expected, costOfSoldCents: cogs, cashCollectedCents: input.cashCollected ?? 0, notes: input.notes, routeStopId: input.routeStopId })
      .returning({ id: machineVisits.id });
    if (lines.length)
      await tx.insert(machineVisitLines).values(
        lines.map((l) => ({ organizationId: actor.organizationId, visitId: v.id, slotId: l.slot.s.id, slotCode: l.slot.s.code, productId: l.slot.s.productId, previousLevel: l.slot.s.currentLevel, counted: l.counted, removed: l.removed, added: l.added, sold: l.sold, priceCents: l.price, unitCostCents: l.cost })),
      );
    for (const l of lines) {
      await tx.update(machineSlots).set({ currentLevel: l.after }).where(eq(machineSlots.id, l.slot.s.id));
      if (l.added && l.slot.s.productId) await tx.insert(stockMoves).values({ organizationId: actor.organizationId, productId: l.slot.s.productId, qty: -l.added, kind: "load", machineId: m.id, visitId: v.id, createdBy: actor.userId });
      if (l.removed && l.slot.s.productId) await tx.insert(stockMoves).values({ organizationId: actor.organizationId, productId: l.slot.s.productId, qty: 0, kind: "spoilage", machineId: m.id, visitId: v.id, note: `${l.removed} removed from ${l.slot.s.code} (expired/damaged)`, createdBy: actor.userId });
    }
    if (input.cashCollected) {
      const today = fmtTz(now, actor.timezone, "yyyy-MM-dd");
      const [r] = await tx
        .insert(machineRevenue)
        .values({ organizationId: actor.organizationId, machineId: m.id, siteId: m.siteId, channel: "cash", periodStart: prev ? fmtTz(prev.at, actor.timezone, "yyyy-MM-dd") : today, periodEnd: today, grossCents: input.cashCollected, visitId: v.id, source: "visit", createdBy: actor.userId })
        .returning({ id: machineRevenue.id });
      await postRevenue(tx, actor, { id: r.id, date: today, channel: "cash", gross: input.cashCollected, fees: 0, code: m.code });
    }
    if (input.routeStopId) await tx.update(routeStops).set({ visitId: v.id }).where(and(eq(routeStops.id, input.routeStopId), eq(routeStops.machineId, m.id)));
    if (input.resolveReports)
      await tx
        .update(machineReports)
        .set({ status: "resolved", resolution: "Restocked / checked on visit", resolvedBy: actor.userId, resolvedAt: now })
        .where(and(eq(machineReports.machineId, m.id), eq(machineReports.status, "open"), inArray(machineReports.kind, ["out_of_stock", "request"])));
    await emit({ type: "vending.visit_recorded", entityType: "vending_machine", entityId: m.id, payload: { visitId: v.id, unitsSold, expected } });
    return { id: v.id, unitsSold, expectedSalesCents: expected };
  },
});

export async function getVisit(actor: Actor, id: string) {
  return query(actor, "vending.view", async (tx) => {
    const [v] = await tx.select({ v: machineVisits, by: user.name }).from(machineVisits).leftJoin(user, eq(user.id, machineVisits.userId)).where(and(eq(machineVisits.id, id), eq(machineVisits.organizationId, actor.organizationId)));
    if (!v) throw notFound("Visit");
    const lines = await tx.select({ l: machineVisitLines, product: vendingProducts.name }).from(machineVisitLines).leftJoin(vendingProducts, eq(vendingProducts.id, machineVisitLines.productId)).where(eq(machineVisitLines.visitId, id)).orderBy(asc(machineVisitLines.slotCode));
    return { ...v, lines };
  });
}

// ---------- Card / cashless / rental income ----------

export const addRevenue = defineCommand({
  name: "vending.addRevenue",
  permission: "vending.manage",
  input: z
    .object({
      machineId: z.uuid(),
      channel: z.enum(["card", "rental", "cash", "other"]),
      periodStart: z.iso.date(),
      periodEnd: z.iso.date(),
      gross: optMoneyInput,
      fees: optMoneyInput,
      transactions: z.coerce.number().int().min(0).optional().nullable(),
      unitsLost: z.coerce.number().int().min(0).optional().nullable(),
      note: optText(500),
      source: z.enum(["manual", "csv"]).default("manual"),
    })
    .refine((v) => v.periodEnd >= v.periodStart, { message: "End is before start", path: ["periodEnd"] }),
  run: async ({ tx, actor, emit }, input) => {
    const m = await machineFor(tx, actor, input.machineId);
    if (!input.gross || input.gross <= 0) throw invalid("Enter the amount", { gross: ["Enter the amount"] });
    const fees = input.fees ?? 0;
    if (fees > input.gross) throw invalid("Fees are more than the sales", { fees: ["Too high"] });
    const [r] = await tx
      .insert(machineRevenue)
      .values({ organizationId: actor.organizationId, machineId: m.id, siteId: m.siteId, channel: input.channel, periodStart: input.periodStart, periodEnd: input.periodEnd, grossCents: input.gross, feesCents: fees, transactions: input.transactions ?? null, unitsLost: input.unitsLost ?? null, note: input.note, source: input.source, createdBy: actor.userId })
      .returning({ id: machineRevenue.id });
    await postRevenue(tx, actor, { id: r.id, date: input.periodEnd, channel: input.channel, gross: input.gross, fees, code: m.code });
    await emit({ type: "vending.revenue_recorded", entityType: "vending_machine", entityId: m.id, payload: { channel: input.channel, gross: input.gross } });
    return r;
  },
});

/** CSV rows: machine code, period start, period end, gross, fees, transactions[, units lost]. One bad row stops nothing else. */
export async function importRevenueCsv(actor: Actor, channel: "card" | "rental", rows: string[][]) {
  const machines = await query(actor, "vending.manage", (tx) => tx.select({ id: vendingMachines.id, code: vendingMachines.code }).from(vendingMachines).where(eq(vendingMachines.organizationId, actor.organizationId)));
  const byCode = new Map(machines.map((m) => [m.code.toUpperCase(), m.id]));
  const results: { row: number; ok: boolean; message?: string }[] = [];
  const body = rows[0]?.[0]?.toLowerCase().includes("machine") ? rows.slice(1) : rows;
  for (const [i, r] of body.entries()) {
    const [code, start, end, gross, fees, tx, lost] = r.map((c) => c?.trim());
    const id = byCode.get((code ?? "").toUpperCase());
    if (!id) {
      results.push({ row: i + 1, ok: false, message: `Unknown machine "${code}"` });
      continue;
    }
    const res = await addRevenue(actor, { machineId: id, channel, periodStart: start, periodEnd: end, gross, fees: fees || "0", transactions: tx || null, unitsLost: lost || null, source: "csv" } as never);
    results.push({ row: i + 1, ok: res.ok, message: res.ok ? undefined : res.error.message });
  }
  return results;
}

// ---------- Restock planning ----------

export type ForecastRow = {
  machineId: string; code: string; name: string; kind: string; siteName: string | null; lat: number | null; lng: number | null;
  lastVisit: Date | null; daysSince: number | null; capacity: number; levelAfterLastVisit: number; estimatedLevel: number; fillPct: number;
  unitsPerDay: number; needs: number; openOutOfStock: number; openIssues: number;
  slots: { slotId: string; code: string; productId: string | null; productName: string | null; capacity: number; estimated: number; need: number }[];
};

/**
 * Estimates how full each deployed machine is now from its sales rate (units sold ÷ days, over the last visits),
 * so you can see which ones need a restock before driving there.
 */
export async function restockForecast(actor: Actor, now = new Date()): Promise<ForecastRow[]> {
  return query(actor, "vending.view", async (tx) => {
    const machines = await tx.select({ m: vendingMachines, site: vendingSites }).from(vendingMachines).leftJoin(vendingSites, eq(vendingSites.id, vendingMachines.siteId)).where(and(eq(vendingMachines.organizationId, actor.organizationId), inArray(vendingMachines.status, ["deployed", "maintenance"])));
    if (!machines.length) return [];
    const ids = machines.map((x) => x.m.id);
    const [slots, visits, reports] = await Promise.all([
      tx.select({ s: machineSlots, name: vendingProducts.name }).from(machineSlots).leftJoin(vendingProducts, eq(vendingProducts.id, machineSlots.productId)).where(inArray(machineSlots.machineId, ids)),
      tx.select({ id: machineVisits.id, machineId: machineVisits.machineId, at: machineVisits.visitedAt }).from(machineVisits).where(and(inArray(machineVisits.machineId, ids), sql`${machineVisits.visitedAt} > now() - interval '120 days'`)).orderBy(asc(machineVisits.visitedAt)),
      tx.select({ machineId: machineReports.machineId, kind: machineReports.kind }).from(machineReports).where(and(inArray(machineReports.machineId, ids), eq(machineReports.status, "open"))),
    ]);
    const lines = visits.length ? await tx.select({ visitId: machineVisitLines.visitId, slotId: machineVisitLines.slotId, sold: machineVisitLines.sold }).from(machineVisitLines).where(inArray(machineVisitLines.visitId, visits.map((v) => v.id))) : [];
    return machines
      .map(({ m, site }) => {
        const mv = visits.filter((v) => v.machineId === m.id);
        const last = mv.at(-1)?.at ?? null;
        const first = mv[0]?.at ?? null;
        const span = first && last ? Math.max(1, (last.getTime() - first.getTime()) / DAY) : 0;
        const daysSince = last ? (now.getTime() - last.getTime()) / DAY : null;
        const ms = slots.filter((s) => s.s.machineId === m.id);
        const slotRows = ms.map((s) => {
          // sold in visits after the first (the first visit's "sold" covers time before our window)
          const soldUnits = lines.filter((l) => l.slotId === s.s.id && mv.slice(1).some((v) => v.id === l.visitId)).reduce((a, l) => a + l.sold, 0);
          const rate = span ? soldUnits / span : 0;
          const estimated = Math.max(0, Math.round(s.s.currentLevel - rate * (daysSince ?? 0)));
          return { slotId: s.s.id, code: s.s.code, productId: s.s.productId, productName: s.name, capacity: s.s.capacity, estimated, need: s.s.capacity - estimated, rate };
        });
        const capacity = slotRows.reduce((a, s) => a + s.capacity, 0);
        const est = slotRows.reduce((a, s) => a + s.estimated, 0);
        const rep = reports.filter((r) => r.machineId === m.id);
        return {
          machineId: m.id, code: m.code, name: m.name, kind: m.kind, siteName: site?.name ?? null, lat: site?.lat ?? null, lng: site?.lng ?? null,
          lastVisit: last, daysSince: daysSince === null ? null : Math.round(daysSince * 10) / 10, capacity,
          levelAfterLastVisit: ms.reduce((a, s) => a + s.s.currentLevel, 0), estimatedLevel: est, fillPct: capacity ? Math.round((est / capacity) * 100) : 100,
          unitsPerDay: Math.round(slotRows.reduce((a, s) => a + s.rate, 0) * 10) / 10, needs: capacity - est,
          openOutOfStock: rep.filter((r) => r.kind === "out_of_stock").length, openIssues: rep.length,
          slots: slotRows.map(({ rate: _r, ...x }) => x),
        };
      })
      .sort((a, b) => b.openOutOfStock - a.openOutOfStock || a.fillPct - b.fillPct);
  });
}

/** What to load in the van for a set of machines, against warehouse stock. */
export async function pickList(actor: Actor, machineIds: string[]) {
  const forecast = (await restockForecast(actor)).filter((f) => machineIds.includes(f.machineId));
  const need = new Map<string, { productId: string; name: string; units: number }>();
  for (const f of forecast) for (const s of f.slots) if (s.productId && s.need > 0) need.set(s.productId, { productId: s.productId, name: s.productName ?? "", units: (need.get(s.productId)?.units ?? 0) + s.need });
  if (!need.size) return [];
  const stock = await query(actor, "vending.view", (tx) =>
    tx
      .select({ id: vendingProducts.id, caseSize: vendingProducts.caseSize, onHand: sql<number>`(select coalesce(sum(qty),0)::int from stock_moves sm where sm.product_id = ${q(vendingProducts.id)})` })
      .from(vendingProducts)
      .where(inArray(vendingProducts.id, [...need.keys()])),
  );
  return [...need.values()]
    .map((n) => {
      const s = stock.find((x) => x.id === n.productId);
      return { ...n, onHand: s?.onHand ?? 0, shortfall: Math.max(0, n.units - (s?.onHand ?? 0)), cases: s ? Math.ceil(n.units / s.caseSize) : null };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- Routes ----------

export const saveRoute = defineCommand({
  name: "vending.saveRoute",
  permission: "vending.service",
  input: z.object({ id: z.uuid().optional(), name: z.string().trim().min(1).max(120), date: z.iso.date(), assignedTo: uuidOrNull, machineIds: z.array(z.uuid()).min(1, "Add at least one machine").max(100), notes: optText(1000) }),
  run: async ({ tx, actor }, input) => {
    const ms = await tx.select({ id: vendingMachines.id }).from(vendingMachines).where(and(inArray(vendingMachines.id, input.machineIds), eq(vendingMachines.organizationId, actor.organizationId)));
    if (ms.length !== new Set(input.machineIds).size) throw invalid("Unknown machine");
    if (input.assignedTo) {
      const [mm] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, input.assignedTo), eq(memberships.status, "active")));
      if (!mm) throw invalid("Choose an active team member");
    }
    let id = input.id;
    if (id) {
      const [r] = await tx.update(vendingRoutes).set({ name: input.name, date: input.date, assignedTo: input.assignedTo, notes: input.notes }).where(and(eq(vendingRoutes.id, id), eq(vendingRoutes.organizationId, actor.organizationId))).returning({ id: vendingRoutes.id, status: vendingRoutes.status });
      if (!r) throw notFound("Route");
      if (r.status === "done") throw precondition("This route is finished.");
      // keep stops already visited
      await tx.delete(routeStops).where(and(eq(routeStops.routeId, id), sql`${routeStops.visitId} is null`));
    } else {
      [{ id }] = await tx.insert(vendingRoutes).values({ organizationId: actor.organizationId, name: input.name, date: input.date, assignedTo: input.assignedTo, notes: input.notes, createdBy: actor.userId }).returning({ id: vendingRoutes.id });
    }
    await tx
      .insert(routeStops)
      .values([...new Set(input.machineIds)].map((machineId, i) => ({ organizationId: actor.organizationId, routeId: id!, machineId, sortOrder: i })))
      .onConflictDoUpdate({ target: [routeStops.routeId, routeStops.machineId], set: { sortOrder: sql`excluded.sort_order` } });
    return { id: id! };
  },
});

export const setRouteStatus = defineCommand({
  name: "vending.setRouteStatus",
  permission: "vending.service",
  input: z.object({ id: z.uuid(), status: z.enum(["planned", "in_progress", "done"]) }),
  run: async ({ tx, actor }, input) => {
    const [r] = await tx.update(vendingRoutes).set({ status: input.status }).where(and(eq(vendingRoutes.id, input.id), eq(vendingRoutes.organizationId, actor.organizationId))).returning({ id: vendingRoutes.id });
    if (!r) throw notFound("Route");
  },
});

export const deleteRoute = defineCommand({
  name: "vending.deleteRoute",
  permission: "vending.service",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.delete(vendingRoutes).where(and(eq(vendingRoutes.id, input.id), eq(vendingRoutes.organizationId, actor.organizationId)));
  },
});

export async function listRoutes(actor: Actor) {
  return query(actor, "vending.view", (tx) =>
    tx
      .select({
        r: vendingRoutes,
        driver: user.name,
        stops: sql<number>`(select count(*)::int from vending_route_stops s where s.route_id = ${q(vendingRoutes.id)})`,
        done: sql<number>`(select count(*)::int from vending_route_stops s where s.route_id = ${q(vendingRoutes.id)} and s.visit_id is not null)`,
      })
      .from(vendingRoutes)
      .leftJoin(user, eq(user.id, vendingRoutes.assignedTo))
      .where(eq(vendingRoutes.organizationId, actor.organizationId))
      .orderBy(desc(vendingRoutes.date))
      .limit(100),
  );
}

export async function getRoute(actor: Actor, id: string) {
  return query(actor, "vending.view", async (tx) => {
    const [r] = await tx.select({ r: vendingRoutes, driver: user.name }).from(vendingRoutes).leftJoin(user, eq(user.id, vendingRoutes.assignedTo)).where(and(eq(vendingRoutes.id, id), eq(vendingRoutes.organizationId, actor.organizationId)));
    if (!r) throw notFound("Route");
    const stops = await tx
      .select({ stop: routeStops, m: vendingMachines, site: vendingSites })
      .from(routeStops)
      .innerJoin(vendingMachines, eq(vendingMachines.id, routeStops.machineId))
      .leftJoin(vendingSites, eq(vendingSites.id, vendingMachines.siteId))
      .where(eq(routeStops.routeId, id))
      .orderBy(asc(routeStops.sortOrder));
    return { ...r, stops };
  });
}

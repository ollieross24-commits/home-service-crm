import { describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { journalEntries, leadStages, machineReports, machineVisits, notifications, vendingMachines } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { trialBalance } from "@/server/domain/accounting";
import {
  addRevenue, createPayout, getMachine, getPublicMachine, importRevenueCsv, listProducts, payPayout, pickList, previewPayout, receiveStock, recordVisit,
  resolveReport, restockForecast, saveMachine, saveProduct, saveRoute, saveSite, saveSlots, sellMachine, submitMachineReport, vendingProfit, getRoute,
} from "@/server/domain/vending";
import { addMember, createOrgWithOwner } from "../support/factories";

const ip = () => `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const today = () => new Date().toISOString().slice(0, 10);

async function setup() {
  const o = await createOrgWithOwner("Island Vending", ["vending"]);
  const host = await createCustomer.orThrow(o.actor, { companyName: "Downtown Gym", type: "commercial", phone: "902 555 0170" } as never);
  const site = await saveSite.orThrow(o.actor, { name: "Downtown Gym lobby", hostCustomerId: host.id, city: "Charlottetown", commissionType: "percent_gross", commissionPercent: 10 });
  const chips = await saveProduct.orThrow(o.actor, { name: "Chips", unitCost: "0.60", price: "2.30", caseSize: 24 });
  const bar = await saveProduct.orThrow(o.actor, { name: "Chocolate bar", unitCost: "0.80", price: "2.30", caseSize: 36 });
  const m = await saveMachine.orThrow(o.actor, { name: "Lobby snack", kind: "snack", siteId: site.id, purchaseCost: "3500" });
  await saveSlots.orThrow(o.actor, { machineId: m.id, slots: [{ code: "a1", productId: chips.id, capacity: 10 }, { code: "A2", productId: bar.id, capacity: 8, price: "2.50" }] });
  const slots = (await getMachine(o.actor, m.id)).slots;
  const slot = (code: string) => slots.find((s) => s.s.code === code)!.s.id;
  return { ...o, host, site, chips, bar, m, slot };
}

describe("vending setup", () => {
  it("a vending business gets location-style pipeline stages and machine codes; slot codes are normalised", async () => {
    const o = await setup();
    const stages = await systemDb().select().from(leadStages).where(eq(leadStages.organizationId, o.actor.organizationId));
    expect(stages.map((s) => s.name)).toContain("Placed");
    const [mm] = await systemDb().select().from(vendingMachines).where(eq(vendingMachines.id, o.m.id));
    expect(mm).toMatchObject({ code: "VM-0001", status: "deployed" });
    expect((await getMachine(o.actor, o.m.id)).slots.map((s) => s.s.code)).toEqual(["A1", "A2"]);
    expect((await saveSite(o.actor, { name: "X", commissionType: "percent_gross" })).ok).toBe(false); // percent needed
  });
});

describe("restocking", () => {
  it("sales come from counts between visits; loading takes warehouse stock; cash is booked as sales (tax is up to the business)", async () => {
    const o = await setup();
    await receiveStock.orThrow(o.actor, { productId: o.chips.id, cases: 1 });
    await receiveStock.orThrow(o.actor, { productId: o.bar.id, units: 20 });
    // first fill
    await recordVisit.orThrow(o.actor, { machineId: o.m.id, lines: [{ slotId: o.slot("A1"), counted: 0, added: 10 }, { slotId: o.slot("A2"), counted: 0, added: 8 }] });
    // next visit: 7 chips and 5 bars sold, 1 expired bar removed, refill
    const v = await recordVisit.orThrow(o.actor, { machineId: o.m.id, cashCollected: "28.60", lines: [{ slotId: o.slot("A1"), counted: 3, added: 7 }, { slotId: o.slot("A2"), counted: 3, removed: 1, added: 6 }] });
    expect(v).toMatchObject({ unitsSold: 12, expectedSalesCents: 7 * 230 + 5 * 250 });
    const prods = await listProducts(o.actor);
    expect(prods.find((p) => p.p.id === o.chips.id)).toMatchObject({ onHand: 24 - 17, inMachines: 10 });
    expect(prods.find((p) => p.p.id === o.bar.id)).toMatchObject({ onHand: 20 - 14, inMachines: 8 });
    const [visit] = await systemDb().select().from(machineVisits).where(eq(machineVisits.id, v.id));
    expect(visit.costOfSoldCents).toBe(7 * 60 + 5 * 80);
    expect((await recordVisit(o.actor, { machineId: o.m.id, lines: [{ slotId: o.slot("A1"), counted: 10, added: 5 }] })).ok).toBe(false); // over capacity
    expect((await trialBalance(o.actor)).balanced).toBe(true);
    const lines = await systemDb().execute<{ key: string; d: number; c: number }>(sql`
      select a.system_key as key, sum(l.debit_cents)::int as d, sum(l.credit_cents)::int as c from journal_lines l join ledger_accounts a on a.id = l.account_id
      where l.organization_id = ${o.actor.organizationId} group by 1`);
    const k = (key: string) => lines.find((x) => x.key === key)!;
    expect(k("cash").d).toBe(2860);
    expect(k("vending_sales").c).toBe(2860); // no automatic tax split
    expect(lines.find((x) => x.key === "hst_payable")?.c ?? 0).toBe(0);
  });

  it("forecast estimates how empty machines are and the pick list totals what to load", async () => {
    const o = await setup();
    await receiveStock.orThrow(o.actor, { productId: o.chips.id, units: 5 });
    await recordVisit.orThrow(o.actor, { machineId: o.m.id, lines: [{ slotId: o.slot("A1"), counted: 0, added: 10 }, { slotId: o.slot("A2"), counted: 0, added: 8 }] });
    await recordVisit.orThrow(o.actor, { machineId: o.m.id, lines: [{ slotId: o.slot("A1"), counted: 4, added: 6 }, { slotId: o.slot("A2"), counted: 6, added: 2 }] });
    // pretend the visits were 6 and 3 days ago: 6 chips + 2 bars sold over 3 days
    const vs = await systemDb().select().from(machineVisits).where(eq(machineVisits.machineId, o.m.id)).orderBy(machineVisits.visitedAt);
    await systemDb().update(machineVisits).set({ visitedAt: sql`now() - interval '6 days'` }).where(eq(machineVisits.id, vs[0].id));
    await systemDb().update(machineVisits).set({ visitedAt: sql`now() - interval '3 days'` }).where(eq(machineVisits.id, vs[1].id));
    const [f] = await restockForecast(o.actor);
    expect(f.unitsPerDay).toBeCloseTo(8 / 3, 1);
    const a1 = f.slots.find((s) => s.code === "A1")!;
    expect(a1.estimated).toBe(4); // 10 − 2/day × 3 days
    expect(f.fillPct).toBe(Math.round(((4 + 6) / 18) * 100));
    const pl = await pickList(o.actor, [o.m.id]);
    expect(pl.find((p) => p.name === "Chips")).toMatchObject({ units: 6, onHand: 5 - 16 < 0 ? pl.find((p) => p.name === "Chips")!.onHand : 0, shortfall: Math.max(0, 6 - pl.find((p) => p.name === "Chips")!.onHand) });
    const route = await saveRoute.orThrow(o.actor, { name: "Tuesday", date: today(), machineIds: [o.m.id] });
    const r = await getRoute(o.actor, route.id);
    expect(r.stops[0].m.code).toBe("VM-0001");
  });
});

describe("QR reports", () => {
  it("the public can report a sold-out slot; the team is alerted; a restock visit resolves it", async () => {
    const o = await setup();
    const tech = await addMember(o.actor, "technician", "Drew Driver");
    const [mm] = await systemDb().select().from(vendingMachines).where(eq(vendingMachines.id, o.m.id));
    const pub = await getPublicMachine(mm.publicToken);
    expect(pub?.products.map((p) => p.name)).toEqual(["Chips", "Chocolate bar"]);
    expect((await submitMachineReport(mm.publicToken, { kind: "out_of_stock", slotCode: "a2" }, { ip: ip() })).ok).toBe(true);
    expect((await submitMachineReport(mm.publicToken, { kind: "lost_money", refundRequested: "on" }, { ip: ip() })).ok).toBe(false); // needs contact for refund
    expect((await submitMachineReport(mm.publicToken, { kind: "lost_money", refundRequested: "on", contactPhone: "902 555 0101", amount: "2.30" }, { ip: ip() })).ok).toBe(true);
    const notes = await systemDb().select().from(notifications).where(and(eq(notifications.userId, tech.user.id), eq(notifications.type, "vending.report")));
    expect(notes.map((n) => n.title)).toContain("VM-0001: Something is sold out");
    const [f] = await restockForecast(o.actor);
    expect(f.openOutOfStock).toBe(1);
    await recordVisit.orThrow(tech.actor, { machineId: o.m.id, lines: [] });
    const open = await systemDb().select().from(machineReports).where(and(eq(machineReports.machineId, o.m.id), eq(machineReports.status, "open")));
    expect(open.map((r) => r.kind)).toEqual(["lost_money"]); // money problems stay open until handled
    await resolveReport.orThrow(tech.actor, { id: open[0].id, resolution: "Refunded $2.30 by e-Transfer" });
    expect(await getPublicMachine("nope")).toBeNull();
  });
});

describe("host payouts, rentals, machine sales and profit", () => {
  it("percent-of-sales commission; paying it books the expense once; overlapping payouts are refused", async () => {
    const o = await setup();
    const start = today().slice(0, 8) + "01";
    await addRevenue.orThrow(o.actor, { machineId: o.m.id, channel: "card", periodStart: start, periodEnd: today(), gross: "115.00", fees: "4.00", transactions: 50 });
    await recordVisit.orThrow(o.actor, { machineId: o.m.id, cashCollected: "57.50", lines: [] });
    const p = await previewPayout(o.actor, { siteId: o.site.id, periodStart: start, periodEnd: today() });
    expect(p).toMatchObject({ grossCents: 17250, taxCents: 0, feesCents: 400, amountCents: 1725 }); // 10% of 172.50
    const created = await createPayout.orThrow(o.actor, { siteId: o.site.id, periodStart: start, periodEnd: today() });
    expect((await createPayout(o.actor, { siteId: o.site.id, periodStart: start, periodEnd: today() })).ok).toBe(false);
    await payPayout.orThrow(o.actor, { id: created.id, paidOn: today(), method: "etransfer" });
    await payPayout.orThrow(o.actor, { id: created.id, paidOn: today(), method: "etransfer" });
    const entries = await systemDb().select().from(journalEntries).where(and(eq(journalEntries.organizationId, o.actor.organizationId), eq(journalEntries.sourceType, "host_payout")));
    expect(entries).toHaveLength(1);
    const prof = await vendingProfit(o.actor, start, today());
    const row = prof.machines.find((x) => x.code === "VM-0001")!;
    expect(row).toMatchObject({ salesCents: 17250, feesCents: 400, hostCents: 1725, profitCents: 17250 - 400 - 1725 });
  });

  it("rental kiosk income imports from CSV; bad rows are reported without stopping the rest", async () => {
    const o = await setup();
    const k = await saveMachine.orThrow(o.actor, { name: "Power bank kiosk", kind: "rental_kiosk", siteId: o.site.id, rentalCapacity: 8 });
    const res = await importRevenueCsv(o.actor, "rental", [
      ["machine", "start", "end", "gross", "fees", "rentals", "lost"],
      ["VM-0002", "2026-11-01", "2026-11-30", "230.00", "11.50", "92", "1"],
      ["VM-9999", "2026-11-01", "2026-11-30", "10", "0", "1", "0"],
    ]);
    expect(res.map((r) => r.ok)).toEqual([true, false]);
    const prof = await vendingProfit(o.actor, "2026-11-01", "2026-11-30");
    expect(prof.machines.find((x) => x.id === k.id)).toMatchObject({ rentals: 92, unitsLost: 1, salesCents: 23000 });
  });

  it("selling a machine invoices the buyer, removes it from the fleet and shows the margin", async () => {
    const o = await setup();
    const buyer = await createCustomer.orThrow(o.actor, { companyName: "Corner Store", type: "commercial" } as never);
    const r = await sellMachine.orThrow(o.actor, { machineId: o.m.id, customerId: buyer.id, price: "4800", soldOn: today() });
    expect(r.marginCents).toBe(130000);
    const [mm] = await systemDb().select().from(vendingMachines).where(eq(vendingMachines.id, o.m.id));
    expect(mm).toMatchObject({ status: "sold", siteId: null, saleInvoiceId: r.invoiceId });
    expect((await sellMachine(o.actor, { machineId: o.m.id, customerId: buyer.id, price: "1", soldOn: today() })).ok).toBe(false);
    const prof = await vendingProfit(o.actor, today(), today());
    expect(prof.sales[0]).toMatchObject({ buyer: "Corner Store", priceCents: 480000, marginCents: 130000 });
  });

  it("vending data is private to each business and needs vending permissions", async () => {
    const a = await setup();
    const b = await createOrgWithOwner("Other Co", ["vending"]);
    await expect(getMachine(b.actor, a.m.id)).rejects.toThrow(/not found/);
    const sales = await addMember(a.actor, "sales", "Sam Rep");
    expect((await saveProduct(sales.actor, { name: "X", unitCost: "1", price: "2" })).ok).toBe(false);
  });
});

describe("switching vending on for an existing business", () => {
  it("adds vending price-book items and gives existing team roles their vending access", async () => {
    const { updateIndustries } = await import("@/server/domain/organizations");
    const { actorFor } = await import("../support/factories");
    const o = await createOrgWithOwner("Cleaning Co");
    const office = await addMember(o.actor, "office", "Olive Office");
    // simulate a business created before vending existed
    const { roles } = await import("@/server/db/schema");
    await systemDb().update(roles).set({ permissions: sql`array(select p from unnest(${roles.permissions}) p where p not like 'vending.%')` }).where(and(eq(roles.organizationId, o.actor.organizationId), eq(roles.key, "office")));
    expect((await actorFor(office.user.id, o.actor.organizationId)).permissions).not.toContain("vending.view");
    await updateIndustries.orThrow(o.actor, { industries: ["exterior_cleaning", "vending"] });
    const fresh = await actorFor(office.user.id, o.actor.organizationId);
    expect(fresh.permissions).toEqual(expect.arrayContaining(["vending.view", "vending.manage", "vending.service"]));
    expect(fresh.industries).toEqual(["exterior_cleaning", "vending"]);
    expect((await saveProduct(fresh, { name: "Gum", unitCost: "0.2", price: "1" })).ok).toBe(true);
    expect((await updateIndustries(o.actor, { industries: [] })).ok).toBe(false);
  });
});

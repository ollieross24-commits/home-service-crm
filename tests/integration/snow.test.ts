import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { invoices, jobs, snowClients } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { transitionJobStatus } from "@/server/domain/jobs";
import { addSnowClient, billSeasonFee, billSnowVisits, listSnowClients, removeSnowClient, runSnowRun, snowBoard, updateSnowClient } from "@/server/domain/snow";
import { shiftIsoDay, todayIso } from "@/lib/dates";
import { addMember, createOrgWithOwner } from "../support/factories";

const phone = () => `902555${Math.floor(1000 + Math.random() * 8999)}`;
type O = Awaited<ReturnType<typeof createOrgWithOwner>>;
async function cust(o: O, name: string, lat: number, lng: number) {
  const c = await createCustomer(o.actor, { firstName: name, lastName: "Snow", phone: phone(), email: `${name.toLowerCase()}${Math.floor(Math.random() * 1e6)}@example.com`, address: { line1: `${name} St`, city: "Charlottetown", province: "PE", lat, lng } });
  if (!c.ok) throw new Error(c.error.message);
  return c.data.id;
}
const outbound = async (o: O) => Number((await systemDb().execute<{ n: number }>(sql`select count(*)::int as n from outbound_emails where organization_id = ${o.actor.organizationId} and category not like 'notification.%'`))[0].n);

describe("snow clearing", () => {
  it("storm run makes one job per client in route order, never twice, and cleared visits are invoiced without emailing", async () => {
    const o = await createOrgWithOwner("Snow Co", ["snow_clearing"]);
    const tara = await addMember(o.actor, "technician", "Tara Snow");
    expect((await addSnowClient(tara.actor, { customerId: await cust(o, "Zed", 46.2, -63.1), contract: "per_visit", price: "30", minutes: 20 })).ok).toBe(false);
    // Three walks along a line; the planner must not zig-zag, so the far end is not in the middle.
    const a = await cust(o, "Alma", 46.20, -63.10);
    const far = await cust(o, "Faye", 46.30, -63.10);
    const mid = await cust(o, "Mick", 46.25, -63.10);
    await addSnowClient.orThrow(o.actor, { customerId: a, contract: "per_visit", price: "30", what: "Front walk and steps", minutes: 20 });
    await addSnowClient.orThrow(o.actor, { customerId: far, contract: "per_visit", price: "45.50", minutes: 30 });
    await addSnowClient.orThrow(o.actor, { customerId: mid, contract: "seasonal", price: "400", minutes: 20 });
    expect((await addSnowClient(o.actor, { customerId: a, contract: "per_visit", price: "30", minutes: 20 })).ok).toBe(false); // already listed
    expect((await listSnowClients(o.actor)).map((c) => c.name).sort()).toEqual(["Alma Snow", "Faye Snow", "Mick Snow"]);

    const day = shiftIsoDay(todayIso(o.actor.timezone), 2);
    const before = await outbound(o);
    const r = await runSnowRun(o.actor, { date: day, startTime: "07:00", assigneeIds: [], note: "Heavy wet snow" });
    expect(r).toMatchObject({ ok: true, created: 3, skipped: 0, problems: [] });
    const board = await snowBoard(o.actor, day);
    expect(board).toHaveLength(3);
    const names = board.map((b) => b.customer.split(" ")[0]);
    expect(new Set(names).size).toBe(3);
    // The middle stop is the one in the middle of the line, wherever the run starts.
    expect(names[1]).toBe("Mick");
    const slots = board.map((b) => b.startsAt!.getTime());
    expect(slots[1]).toBeGreaterThan(slots[0]);
    expect(slots[2]).toBeGreaterThan(slots[1]);
    const prices = Object.fromEntries(board.map((b) => [b.customer.split(" ")[0], b.totalCents]));
    expect(prices.Mick).toBe(0); // seasonal visits are free
    expect(prices.Alma).toBeGreaterThan(3000);
    const [one] = await systemDb().select({ ins: jobs.instructions }).from(jobs).where(eq(jobs.id, board.find((b) => b.customer.startsWith("Alma"))!.id));
    expect(one.ins).toContain("Front walk and steps");
    expect(one.ins).toContain("Heavy wet snow");

    // Pressing it again changes nothing.
    expect(await runSnowRun(o.actor, { date: day, startTime: "07:00", assigneeIds: [] })).toMatchObject({ ok: true, created: 0, skipped: 3 });

    // Clear two walks, bill: only priced, cleared walks are invoiced, and nothing is emailed.
    for (const b of board.filter((x) => !x.customer.startsWith("Faye"))) {
      await transitionJobStatus.orThrow(o.actor, { id: b.id, to: "started" });
      await transitionJobStatus.orThrow(o.actor, { id: b.id, to: "completed" });
    }
    const billed = await billSnowVisits(o.actor, false);
    expect(billed.created).toBe(1); // Alma only: Mick's visit is $0, Faye is not cleared
    expect(await outbound(o)).toBe(before);
    expect((await billSnowVisits(o.actor, false)).created).toBe(0);
  });

  it("seasonal fee is billed once per winter, and removed or paused clients leave the run", async () => {
    const o = await createOrgWithOwner("Snow Co Two", ["snow_clearing"]);
    const c = await cust(o, "Sol", 46.2, -63.1);
    const k = await addSnowClient.orThrow(o.actor, { customerId: c, contract: "seasonal", price: "480", minutes: 20 });
    const day = shiftIsoDay(todayIso(o.actor.timezone), 1);
    const before = await outbound(o);
    const one = await billSeasonFee(o.actor, k.id, day, false);
    expect(one.ok).toBe(true);
    const again = await billSeasonFee(o.actor, k.id, day, false);
    expect(again.ok).toBe(false);
    const [inv] = await systemDb().select().from(invoices).where(eq(invoices.customerId, c));
    expect(inv.subtotalCents).toBe(48000);
    expect(await outbound(o)).toBe(before);
    const [row] = await systemDb().select({ s: snowClients.billedSeason }).from(snowClients).where(eq(snowClients.id, k.id));
    expect(row.s).toMatch(/^\d{4}-\d{2}$/);

    await updateSnowClient.orThrow(o.actor, { id: k.id, contract: "seasonal", price: "480", minutes: 20, active: false });
    expect(await runSnowRun(o.actor, { date: day, startTime: "07:00", assigneeIds: [] })).toMatchObject({ ok: true, created: 0 });
    await removeSnowClient.orThrow(o.actor, { id: k.id });
    expect(await listSnowClients(o.actor)).toHaveLength(0);
  });
});

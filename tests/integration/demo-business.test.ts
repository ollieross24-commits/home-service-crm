import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, invoices, jobs, organizations, servicePlans } from "@/server/db/schema";
import { createDemoBusiness, deleteDemoBusiness } from "@/server/domain/platform/demo";
import { isPlatformOwner, listDemoBusinesses } from "@/server/domain/platform";
import { revenueForecast } from "@/server/domain/dashboard";
import { createPayRun, getPayRun } from "@/server/domain/payroll";
import { actorFor, createOrgWithOwner } from "../support/factories";

describe("demo business", () => {
  it("builds a fully loaded, free business the owner can open, and removes it cleanly", async () => {
    const o = await createOrgWithOwner("Demo Owner Co");
    const { organizationId: demo } = await createDemoBusiness(o.owner.id);
    const db = systemDb();
    const count = async (t: typeof customers | typeof jobs | typeof invoices | typeof servicePlans) =>
      (await db.select({ n: sql<number>`count(*)::int` }).from(t).where(eq(t.organizationId, demo)))[0].n;
    expect(await count(customers)).toBe(150);
    expect(await count(jobs)).toBeGreaterThan(300);
    expect(await count(invoices)).toBeGreaterThan(300);
    expect(await count(servicePlans)).toBe(14);

    const [org] = await db.select().from(organizations).where(eq(organizations.id, demo));
    expect(org.billingStatus).toBe("comped");
    expect((await listDemoBusinesses(o.owner.id)).map((d) => d.id)).toEqual([demo]);

    // A year of sales is enough for the 12-month estimate to unlock.
    const actor = await actorFor(o.owner.id, demo);
    expect((await revenueForecast(actor))?.status).toBe("ready");
    expect(await isPlatformOwner(actor)).toBe(true);

    // Clock-ins and pay rates are there, so a pay run for the last two weeks pays the team.
    const end = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
    const start = new Date(Date.now() - 14 * 86400_000).toISOString().slice(0, 10);
    const run = await createPayRun.orThrow(actor, { periodStart: start, periodEnd: end, payDate: end, frequency: "biweekly" });
    const full = (await getPayRun(actor, run.id)) as unknown as { stubs: unknown[] };
    expect(full.stubs.length).toBeGreaterThanOrEqual(4);

    // The owner's real business isn't removable this way; the demo is, with its made-up team.
    await expect(deleteDemoBusiness(o.organizationId)).rejects.toThrow(/demo/);
    await deleteDemoBusiness(demo);
    expect(await db.select().from(organizations).where(eq(organizations.id, demo))).toHaveLength(0);
    expect(await listDemoBusinesses(o.owner.id)).toHaveLength(0);
  });
});

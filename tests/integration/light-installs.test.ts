import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { jobs, services } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { createTakedowns, listInstalls, listPermanentSystems, syncInstalls, updateInstall } from "@/server/domain/lighting/installs";
import { seasonOf } from "@/lib/lighting";
import { addMember, createOrgWithOwner } from "../support/factories";

async function svc(orgId: string, name: string) {
  const [s] = await systemDb().select().from(services).where(and(eq(services.organizationId, orgId), eq(services.name, name)));
  return s;
}

describe("light installs and takedowns", () => {
  it("records the season's installs, carries storage forward, and makes takedown jobs once", async () => {
    const o = await createOrgWithOwner("Glow Installs", ["holiday_lighting"]);
    const lights = await svc(o.organizationId, "Christmas Lights");
    const c = await createCustomer.orThrow(o.actor, { firstName: "Holly", address: { line1: "12 Holly Lane", city: "Charlottetown", province: "PE" } } as never);
    const item = { serviceId: lights.id, name: lights.name, quantity: 1, unitPriceCents: 60000 };

    // last season, with a storage spot
    const old = await createJob.orThrow(o.actor, { customerId: c.id, items: [item] } as never);
    await systemDb().update(jobs).set({ createdAt: new Date("2025-11-20T15:00:00Z") }).where(eq(jobs.id, old.id));
    expect((await syncInstalls.orThrow(o.actor, { season: 2025 })).added).toBe(1);
    const [prev] = await listInstalls(o.actor, 2025);
    await updateInstall.orThrow(o.actor, { id: prev.install.id, ownership: "customer_owned", storage: "Bin 14", details: "Warm white C9, clips on gutters", feet: 180 });

    // this season's install picks that up
    const job = await createJob.orThrow(o.actor, { customerId: c.id, items: [item] } as never);
    await systemDb().update(jobs).set({ createdAt: new Date("2026-11-20T15:00:00Z") }).where(eq(jobs.id, job.id));
    expect((await syncInstalls.orThrow(o.actor, { season: 2026 })).added).toBe(1);
    expect((await syncInstalls.orThrow(o.actor, { season: 2026 })).added).toBe(0); // idempotent
    let [row] = await listInstalls(o.actor, 2026);
    expect(row.install).toMatchObject({ ownership: "customer_owned", storage: "Bin 14", feet: 180, kind: "seasonal" });
    expect(row.status).toBe("planned");

    // takedown job: no takedown service yet → clear message; then once only
    const takedown = await svc(o.organizationId, "Christmas Light Takedown");
    expect(takedown).toBeTruthy();
    const made = await createTakedowns.orThrow(o.actor, { ids: [row.install.id] });
    expect(made.made).toBe(1);
    expect((await createTakedowns(o.actor, { ids: [row.install.id] })).ok).toBe(false);
    [row] = await listInstalls(o.actor, 2026);
    expect(row.status).toBe("takedown_booked");
    const [tj] = await systemDb().select().from(jobs).where(eq(jobs.id, row.install.takedownJobId!));
    expect(tj.customerId).toBe(c.id);
    expect(tj.instructions).toContain("Bin 14");

    expect(seasonOf("2027-01-10")).toBe(2026);
  });

  it("keeps permanent systems with their warranty, per business, and checks permissions", async () => {
    const o = await createOrgWithOwner("Perma Glow", ["holiday_lighting"]);
    const [perm] = await systemDb().insert(services).values({ organizationId: o.organizationId, name: "Permanent Lighting Install", defaultPriceCents: 400000 }).returning();
    const c = await createCustomer.orThrow(o.actor, { firstName: "Pete" } as never);
    await createJob.orThrow(o.actor, { customerId: c.id, items: [{ serviceId: perm.id, name: perm.name, quantity: 1, unitPriceCents: 400000 }] } as never);
    const season = seasonOf(new Date().toISOString().slice(0, 10));
    await syncInstalls.orThrow(o.actor, { season });
    const [p] = await listInstalls(o.actor, season);
    expect(p.status).toBe("permanent");
    expect(p.install.installedOn).toBeTruthy();
    await updateInstall.orThrow(o.actor, { id: p.install.id, ownership: "customer_owned", warrantyUntil: "2031-12-01", controller: "Gemstone app" });
    expect((await listPermanentSystems(o.actor))[0].install.warrantyUntil).toBe("2031-12-01");
    expect((await createTakedowns(o.actor, { ids: [p.install.id] })).ok).toBe(false); // permanent: no takedown

    const other = await createOrgWithOwner("Other", ["holiday_lighting"]);
    expect(await listInstalls(other.actor, season)).toEqual([]);
    expect((await updateInstall(other.actor, { id: p.install.id, ownership: "rented" })).ok).toBe(false);
    const tech = await addMember(o.actor, "technician", "Tia Tech");
    expect((await createTakedowns(tech.actor, { ids: [p.install.id] })).ok).toBe(false);
  });
});

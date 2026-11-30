import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { withTenant } from "@/server/db/client";
import { auditLogs, organizations, roles, taxRates } from "@/server/db/schema";
import { listTaxRates, upsertTaxRate } from "@/server/domain/organizations";
import { createOrgWithOwner, expectDbError } from "../support/factories";

describe("tenant isolation (row-level security)", () => {
  it("a tenant connection sees only its own organization's rows, even without a WHERE clause", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const b = await createOrgWithOwner("Bravo Wash");

    const seen = await withTenant({ organizationId: a.organizationId, userId: a.owner.id }, async (tx) => ({
      orgs: await tx.select({ id: organizations.id }).from(organizations),
      roles: await tx.select({ org: roles.organizationId }).from(roles),
      taxes: await tx.select({ org: taxRates.organizationId }).from(taxRates),
    }));
    expect(seen.orgs.map((o) => o.id)).toEqual([a.organizationId]);
    expect(seen.roles.length).toBeGreaterThan(0);
    expect(new Set(seen.roles.map((r) => r.org))).toEqual(new Set([a.organizationId]));
    expect(new Set(seen.taxes.map((r) => r.org))).toEqual(new Set([a.organizationId]));
    expect(seen.roles.some((r) => r.org === b.organizationId)).toBe(false);
  });

  it("cannot insert rows into another organization", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const b = await createOrgWithOwner("Bravo Wash");
    await expectDbError(
      withTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) =>
        tx.insert(taxRates).values({ organizationId: b.organizationId, name: "Evil", rateBps: 1 }),
      ),
      /row-level security/,
    );
  });

  it("cannot update another organization's rows (update affects zero rows)", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const b = await createOrgWithOwner("Bravo Wash");
    const res = await withTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) =>
      tx.update(organizations).set({ name: "Hijacked" }).where(eq(organizations.id, b.organizationId)).returning(),
    );
    expect(res).toHaveLength(0);
  });

  it("without an org setting, the app connection sees nothing", async () => {
    await createOrgWithOwner("Alpha Wash");
    const rows = await withTenant({ organizationId: "00000000-0000-0000-0000-000000000000", userId: null }, (tx) =>
      tx.select().from(roles),
    );
    expect(rows).toHaveLength(0);
  });

  it("commands are scoped to the actor's organization", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const b = await createOrgWithOwner("Bravo Wash");
    const [bTax] = await listTaxRates(b.actor);
    // Alpha's owner tries to edit Bravo's tax rate by id
    const res = await upsertTaxRate(a.actor, { id: bTax.id, name: "Hacked", ratePercent: 1 });
    expect(res.ok).toBe(false);
    const after = await listTaxRates(b.actor);
    expect(after[0].name).toBe(bTax.name);
  });

  it("audit trigger records the acting user", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const res = await upsertTaxRate(a.actor, { name: "PST", ratePercent: 7 });
    expect(res.ok).toBe(true);
    const logs = await withTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) =>
      tx.select().from(auditLogs).where(sql`${auditLogs.entityType} = 'tax_rates' and ${auditLogs.action} = 'insert'`),
    );
    const mine = logs.find((l) => (l.after as { name?: string })?.name === "PST");
    expect(mine?.actorUserId).toBe(a.owner.id);
    expect(mine?.organizationId).toBe(a.organizationId);
  });

  it("the app role cannot modify audit logs", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    await expectDbError(
      withTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) => tx.delete(auditLogs)),
      /permission denied/,
    );
  });
});

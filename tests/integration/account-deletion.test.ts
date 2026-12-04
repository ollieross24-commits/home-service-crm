import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, organizations, user } from "@/server/db/schema";
import { accountDeletionPreview, activeMembershipsFor, deleteBusiness, deleteMyAccount } from "@/server/domain/account";
import { createCustomer } from "@/server/domain/customers";
import { addMember, createOrgWithOwner } from "../support/factories";

async function signup(name?: string) {
  const [{ n }] = await systemDb().execute<{ n: number }>("select count(*)::int as n from organizations" as never);
  if (n === 0) await createOrgWithOwner("Platform Owner");
  return createOrgWithOwner(name);
}

describe("deleting data", () => {
  it("an owner deletes the business after typing its name; nobody else can", async () => {
    const a = await signup("Gone Washes");
    const c = await createCustomer(a.actor, { firstName: "Kim" });
    if (!c.ok) throw new Error();
    const office = await addMember(a.actor, "office", "Olive Office");
    await expect(deleteBusiness(office.actor, "Gone Washes")).rejects.toThrow(/owner/);
    await expect(deleteBusiness(a.actor, "Wrong name")).rejects.toThrow(/Type the business name/);
    await deleteBusiness(a.actor, "gone washes");
    expect(await systemDb().select().from(organizations).where(eq(organizations.id, a.actor.organizationId))).toHaveLength(0);
    expect(await systemDb().select().from(customers).where(eq(customers.id, c.data.id))).toHaveLength(0);
  });

  it("deleting an account erases the person, takes solo businesses with it, and waits for a handover when others are on the team", async () => {
    const solo = await signup("Solo Co");
    expect((await accountDeletionPreview(solo.actor)).removed).toEqual(["Solo Co"]);
    await deleteMyAccount(solo.actor);
    expect(await systemDb().select().from(organizations).where(eq(organizations.id, solo.actor.organizationId))).toHaveLength(0);
    const [u] = await systemDb().select().from(user).where(eq(user.id, solo.owner.id));
    expect(u.name).toBe("Deleted user");
    expect(u.email).not.toContain("example");

    const team = await signup("Team Co");
    const tech = await addMember(team.actor, "technician", "Tara Tech");
    expect((await accountDeletionPreview(team.actor)).blockedBy).toEqual(["Team Co"]);
    await expect(deleteMyAccount(team.actor)).rejects.toThrow(/only owner/);
    // A team member leaves; the business and its records stay.
    await deleteMyAccount(tech.actor);
    expect(await activeMembershipsFor(tech.user.id)).toHaveLength(0);
    expect(await systemDb().select().from(organizations).where(eq(organizations.id, team.actor.organizationId))).toHaveLength(1);
  });
});

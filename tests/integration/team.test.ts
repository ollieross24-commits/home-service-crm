import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { domainEvents, eventConsumptions, notifications, roles } from "@/server/db/schema";
import {
  acceptInvitation,
  changeMemberRole,
  getInvitationByToken,
  inviteMember,
  listMembers,
  listRoles,
  setMemberStatus,
  createRole,
  deleteRole,
} from "@/server/domain/team";
import { processEvents } from "@/server/events/processor";
import { actorFor, createOrgWithOwner, createUser } from "../support/factories";

async function roleId(orgId: string, key: string) {
  const [r] = await systemDb().select().from(roles).where(and(eq(roles.organizationId, orgId), eq(roles.key, key)));
  return r.id;
}

describe("team & invitations", () => {
  it("invite → accept creates an active membership with the invited role", async () => {
    const { actor, organizationId } = await createOrgWithOwner();
    const techRole = await roleId(organizationId, "technician");
    const inv = await inviteMember(actor, { email: "Crew@Example.com", name: "Crew Person", roleId: techRole });
    expect(inv.ok).toBe(true);
    if (!inv.ok) return;

    const looked = await getInvitationByToken(inv.data.token);
    expect(looked?.state).toBe("valid");
    expect(looked?.email).toBe("crew@example.com");

    const crew = await createUser("Crew Person", "crew@example.com");
    await acceptInvitation(crew.id, crew.email, inv.data.token);

    const crewActor = await actorFor(crew.id);
    expect(crewActor.organizationId).toBe(organizationId);
    expect(crewActor.roleKey).toBe("technician");
    expect((await getInvitationByToken(inv.data.token))?.state).toBe("accepted");

    // token can't be reused
    const other = await createUser("Other", "other@example.com");
    await expect(acceptInvitation(other.id, other.email, inv.data.token)).rejects.toThrow();
  });

  it("rejects accepting an invitation with a different email", async () => {
    const { actor, organizationId } = await createOrgWithOwner();
    const inv = await inviteMember(actor, { email: "a@example.com", roleId: await roleId(organizationId, "office") });
    if (!inv.ok) throw new Error("invite failed");
    const wrong = await createUser("Wrong", "b@example.com");
    await expect(acceptInvitation(wrong.id, wrong.email, inv.data.token)).rejects.toThrow(/different email/);
  });

  it("technicians cannot invite people", async () => {
    const { actor, organizationId } = await createOrgWithOwner();
    const inv = await inviteMember(actor, { email: "t@example.com", roleId: await roleId(organizationId, "technician") });
    if (!inv.ok) throw new Error();
    const tech = await createUser("Tech", "t@example.com");
    await acceptInvitation(tech.id, tech.email, inv.data.token);
    const techActor = await actorFor(tech.id);
    const res = await inviteMember(techActor, { email: "x@example.com", roleId: await roleId(organizationId, "admin") });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("FORBIDDEN");
  });

  it("keeps at least one owner", async () => {
    const { actor, organizationId } = await createOrgWithOwner();
    const members = await listMembers(actor);
    const res = await changeMemberRole(actor, { membershipId: members[0].id, roleId: await roleId(organizationId, "admin") });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("PRECONDITION");
  });

  it("deactivated members lose access", async () => {
    const { actor, organizationId } = await createOrgWithOwner();
    const inv = await inviteMember(actor, { email: "o@example.com", roleId: await roleId(organizationId, "office") });
    if (!inv.ok) throw new Error();
    const office = await createUser("Office", "o@example.com");
    await acceptInvitation(office.id, office.email, inv.data.token);
    const m = (await listMembers(actor)).find((x) => x.userId === office.id)!;
    const res = await setMemberStatus(actor, { membershipId: m.id, status: "deactivated" });
    expect(res.ok).toBe(true);
    await expect(actorFor(office.id)).rejects.toThrow(/no active membership/);
    // and can be reactivated
    await setMemberStatus(actor, { membershipId: m.id, status: "active" });
    expect((await actorFor(office.id)).roleKey).toBe("office");
  });

  it("custom roles: create, assign-protected delete", async () => {
    const { actor } = await createOrgWithOwner();
    const created = await createRole(actor, { name: "Dispatcher", permissions: ["calendar.view", "calendar.schedule", "not.a.perm"] });
    expect(created.ok).toBe(true);
    const list = await listRoles(actor);
    const d = list.find((r) => r.name === "Dispatcher")!;
    expect(d.permissions).toEqual(["calendar.view", "calendar.schedule"]);
    const del = await deleteRole(actor, { roleId: d.id });
    expect(del.ok).toBe(true);
  });

  it("member.joined event notifies managers exactly once, even if processed twice", async () => {
    const { actor, organizationId, owner } = await createOrgWithOwner();
    const inv = await inviteMember(actor, { email: "n@example.com", roleId: await roleId(organizationId, "technician") });
    if (!inv.ok) throw new Error();
    const tech = await createUser("New Tech", "n@example.com");
    await acceptInvitation(tech.id, tech.email, inv.data.token);

    await processEvents();
    await processEvents();

    const db = systemDb();
    const notes = await db.select().from(notifications).where(eq(notifications.userId, owner.id));
    expect(notes.filter((n) => n.type === "member.joined")).toHaveLength(1);
    const [ev] = await db.select().from(domainEvents).where(eq(domainEvents.type, "member.joined"));
    const cons = await db.select().from(eventConsumptions).where(eq(eventConsumptions.eventId, ev.id));
    expect(cons.find((c) => c.consumer === "notifications.team")?.status).toBe("done");
  });
});

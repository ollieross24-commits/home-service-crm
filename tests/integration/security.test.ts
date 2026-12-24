import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { systemDb } from "@/server/db/client";
import { memberships, rateLimit as limits, roles, user } from "@/server/db/schema";
import { loadActor } from "@/server/auth/context";
import { calendarFeedFor, rotateCalendarFeed } from "@/server/domain/calendar/feed";
import { readFileForActor, uploadFile } from "@/server/domain/files";
import { saveForm } from "@/server/domain/forms";
import { createMcpLink, resolveMcpLink } from "@/server/domain/mcp/links";
import { createTask, deleteTask, setTaskDone } from "@/server/domain/notes";
import { changeMemberRole, createRole, inviteMember, setMemberStatus, updateRolePermissions } from "@/server/domain/team";
import { saveOnboardingItem } from "@/server/domain/team/hub";
import { readOnboardingFile, saveOnboardingAgreement } from "@/server/domain/team/onboarding-files";
import { rateLimit, sweepRateLimits } from "@/server/security/rate-limit";
import type { Actor } from "@/server/domain/_core/actor";
import { actorFor, addMember, createOrgWithOwner } from "../support/factories";

const roleId = async (a: Actor, key: string) => (await systemDb().select().from(roles).where(and(eq(roles.organizationId, a.organizationId), eq(roles.key, key))))[0].id;
const memberId = async (a: Actor, userId: string) => (await systemDb().select().from(memberships).where(and(eq(memberships.organizationId, a.organizationId), eq(memberships.userId, userId))))[0].id;

/** A member with a custom role holding exactly these permissions. */
async function withPermissions(owner: Actor, permissions: string[], name: string) {
  const m = await addMember(owner, "technician", name);
  const r = await createRole(owner, { name: `Role ${name}`, permissions });
  if (!r.ok) throw new Error(r.error.message);
  await systemDb().update(memberships).set({ roleId: r.data.id }).where(eq(memberships.id, await memberId(owner, m.user.id)));
  return { user: m.user, roleId: r.data.id, actor: await actorFor(m.user.id, owner.organizationId) };
}

async function pdf() {
  const d = await PDFDocument.create();
  d.addPage([612, 792]).drawText("Private terms");
  return d.save();
}

describe("nobody can give out more access than they have", () => {
  it("stops a team manager promoting, inviting or building their way up", async () => {
    const o = await createOrgWithOwner();
    const boss = await withPermissions(o.actor, ["team.view", "team.manage", "team.manage_roles"], "Crew Boss");
    const admin = await addMember(o.actor, "admin", "Real Admin");
    const adminRole = await roleId(o.actor, "admin");
    const mine = await memberId(o.actor, boss.user.id);

    expect((await changeMemberRole(boss.actor, { membershipId: mine, roleId: adminRole })).ok).toBe(false);
    expect((await inviteMember(boss.actor, { email: "me.again@example.com", roleId: adminRole, name: "Me Again" })).ok).toBe(false);
    expect((await createRole(boss.actor, { name: "Sneaky", permissions: ["settings.manage"] })).ok).toBe(false);
    expect((await updateRolePermissions(boss.actor, { roleId: boss.roleId, name: "Crew Boss", permissions: ["team.manage_roles", "payroll.run"] })).ok).toBe(false);
    // nor lock out someone above them
    expect((await setMemberStatus(boss.actor, { membershipId: await memberId(o.actor, admin.user.id), status: "deactivated" })).ok).toBe(false);
    // an admin can't add owner-only access to the admin role
    expect((await updateRolePermissions(admin.actor, { roleId: adminRole, name: "Admin", permissions: ["settings.billing"] })).ok).toBe(false);

    // everyday invites still work, for the manager and for the owner
    expect((await inviteMember(boss.actor, { email: "tech@example.com", roleId: await roleId(o.actor, "technician"), name: "New Tech" })).ok).toBe(true);
    expect((await inviteMember(o.actor, { email: "adm@example.com", roleId: adminRole, name: "New Admin" })).ok).toBe(true);
  });
});

describe("private files", () => {
  it("an onboarding PDF opens only for the people it's for, and managers", async () => {
    const o = await createOrgWithOwner();
    const [a, b] = [await addMember(o.actor, "technician", "For Me"), await addMember(o.actor, "technician", "Not Me")];
    const r = await saveOnboardingAgreement(o.actor, { title: "Raise letter", required: true, file: { name: "raise.pdf", bytes: await pdf() }, assignedUserIds: [a.user.id] });
    if (!r.ok) throw new Error(r.error.message);
    expect(await readOnboardingFile(a.actor, r.data.id)).not.toBeNull();
    expect(await readOnboardingFile(o.actor, r.data.id)).not.toBeNull();
    expect(await readOnboardingFile(b.actor, r.data.id)).toBeNull();
    await expect(saveOnboardingAgreement(b.actor, { title: "Mine", required: true, body: "x" })).rejects.toThrow();
  });

  it("attachments follow the permissions of the record they're on", async () => {
    const o = await createOrgWithOwner();
    const tech = await addMember(o.actor, "technician", "Field Tech");
    const doc = await uploadFile(o.actor, { name: "receipt.pdf", bytes: await pdf(), kind: "receipt", entityType: null, entityId: null });
    expect(await readFileForActor(o.actor, doc.id)).not.toBeNull();
    expect(await readFileForActor(tech.actor, doc.id)).toBeNull();
    const other = await createOrgWithOwner();
    expect(await readFileForActor(other.actor, doc.id)).toBeNull();
  });
});

describe("links people are sent to", () => {
  it("must be http or https, never code", async () => {
    const o = await createOrgWithOwner();
    const form = (redirectUrl: string) => saveForm(o.actor, { name: "Quote", fields: [{ id: "email", label: "Email", type: "email", mapTo: "email" }], settings: { redirectUrl } } as never);
    expect((await form("javascript:alert(document.cookie)")).ok).toBe(false);
    expect((await form("https://example.com/thanks")).ok).toBe(true);
    expect((await saveOnboardingItem(o.actor, { kind: "video", title: "Watch", url: "javascript:alert(1)" })).ok).toBe(false);
    expect((await saveOnboardingItem(o.actor, { kind: "video", title: "Watch", url: "https://example.com/v" })).ok).toBe(true);
  });
});

describe("a banned person", () => {
  it("loses calendar and Claude links along with their login", async () => {
    const o = await createOrgWithOwner();
    const cal = await rotateCalendarFeed(o.actor, {});
    const mcp = await createMcpLink(o.actor, { name: "Claude" });
    if (!cal.ok || !mcp.ok) throw new Error("setup failed");
    const calToken = cal.data.url.split("/").pop()!.replace(".ics", "");
    const mcpToken = mcp.data.url.split("/").pop()!;
    expect(await calendarFeedFor(calToken)).not.toBeNull();
    expect(await resolveMcpLink(mcpToken)).not.toBeNull();
    await systemDb().update(user).set({ bannedAt: new Date() }).where(eq(user.id, o.owner.id));
    expect(await loadActor(o.owner.id)).toBeNull();
    expect(await calendarFeedFor(calToken)).toBeNull();
    expect(await resolveMcpLink(mcpToken)).toBeNull();
  });
});

describe("tasks", () => {
  it("can't be ticked off or deleted by someone they have nothing to do with", async () => {
    const o = await createOrgWithOwner();
    const [a, b] = [await addMember(o.actor, "technician", "Task Owner"), await addMember(o.actor, "technician", "Bystander")];
    const t = await createTask(o.actor, { title: "Call the bank", assigneeId: a.user.id });
    if (!t.ok || !t.data) throw new Error("no task");
    expect((await setTaskDone(b.actor, { id: t.data.id, done: true })).ok).toBe(false);
    expect((await deleteTask(b.actor, { id: t.data.id })).ok).toBe(false);
    expect((await setTaskDone(a.actor, { id: t.data.id, done: true })).ok).toBe(true);
    expect((await deleteTask(o.actor, { id: t.data.id })).ok).toBe(true);
  });
});

it("forgets visitors' counts after two days, and never one still in use", async () => {
  const [old, now] = [`t:${crypto.randomUUID()}`, `t:${crypto.randomUUID()}`];
  for (const k of [old, now]) await rateLimit(k, 1, 86400);
  await systemDb().update(limits).set({ lastRequest: Date.now() - 49 * 3600_000 }).where(eq(limits.key, old));
  expect(await sweepRateLimits()).toBeGreaterThan(0);
  expect(await systemDb().select().from(limits).where(eq(limits.key, old))).toHaveLength(0);
  expect(await rateLimit(now, 1, 86400)).toBe(false);
});

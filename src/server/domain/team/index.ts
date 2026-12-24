import "server-only";
import { q } from "@/server/db/qualified";
import { z } from "zod";
import { and, asc, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { employeeProfiles, invitations, memberships, organizations, roles, session, user } from "@/server/db/schema";
import { ALL_PERMISSIONS, beyondOwnAccess, isPermission } from "@/server/auth/permissions";
import { generateToken, hashToken } from "@/server/auth/tokens";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { slugify } from "@/lib/utils";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { assertSeat, startClient } from "../clients/plan";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { conflict, forbidden, invalid, notFound, precondition } from "../_core/errors";
import { appUrl } from "@/lib/app-url";
import { toE164 } from "@/lib/phone";
import { sendSms } from "../inbox";

const INVITE_TTL_DAYS = 7;

/** Nobody can hand out, or take over, more access than they have: that would let a manager make themself an admin. */
function assertCanGrant(actor: Actor, permissions: readonly string[], message = "You can't give someone more access than you have.") {
  if (beyondOwnAccess(actor.permissions, permissions).length) throw forbidden(message);
}

// ---------- Queries ----------

export async function listMembers(actor: Actor) {
  return query(actor, "team.view", (tx) =>
    tx
      .select({
        id: memberships.id,
        userId: memberships.userId,
        name: user.name,
        email: user.email,
        title: memberships.title,
        phone: memberships.phone,
        color: memberships.color,
        status: memberships.status,
        roleId: roles.id,
        roleKey: roles.key,
        roleName: roles.name,
        createdAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(eq(memberships.organizationId, actor.organizationId))
      .orderBy(asc(memberships.status), asc(user.name)),
  );
}

export async function listInvitations(actor: Actor) {
  return query(actor, "team.view", (tx) =>
    tx
      .select({
        id: invitations.id,
        email: invitations.email,
        name: invitations.name,
        roleName: roles.name,
        expiresAt: invitations.expiresAt,
        createdAt: invitations.createdAt,
      })
      .from(invitations)
      .innerJoin(roles, eq(roles.id, invitations.roleId))
      .where(and(eq(invitations.organizationId, actor.organizationId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      .orderBy(desc(invitations.createdAt)),
  );
}

export async function listRoles(actor: Actor) {
  return query(actor, null, async (tx) => {
    const rows = await tx
      .select({
        id: roles.id,
        key: roles.key,
        name: roles.name,
        description: roles.description,
        isSystem: roles.isSystem,
        permissions: roles.permissions,
        memberCount: sql<number>`(select count(*)::int from memberships m where m.role_id = ${q(roles.id)})`,
      })
      .from(roles)
      .where(eq(roles.organizationId, actor.organizationId))
      .orderBy(desc(roles.isSystem), asc(roles.name));
    return rows;
  });
}

// ---------- Invitations ----------

async function sendInviteEmail(opts: { orgName: string; orgId: string; email: string; name: string | null; inviterName: string; token: string; inviteId: string }) {
  const url = `${appUrl()}/invite/${opts.token}`;
  return sendEmail({
    organizationId: opts.orgId,
    to: opts.email,
    subject: `${opts.inviterName} invited you to ${opts.orgName}`,
    category: "team.invitation",
    entityType: "invitation",
    entityId: opts.inviteId,
    html: emailLayout({
      businessName: opts.orgName,
      heading: `Join ${opts.orgName}`,
      bodyHtml: `<p>Hi${opts.name ? " " + escapeHtml(opts.name) : ""},</p><p>${escapeHtml(opts.inviterName)} invited you to join <strong>${escapeHtml(opts.orgName)}</strong>. Create your account to see your schedule and jobs.</p><p>This invitation expires in ${INVITE_TTL_DAYS} days.</p>`,
      action: { label: "Accept invitation", url },
    }),
    text: `${opts.inviterName} invited you to join ${opts.orgName}. Accept: ${url}`,
  });
}

export const inviteInput = z.object({
  email: z.email("Enter a valid email").transform((v) => v.toLowerCase().trim()),
  name: z.string().trim().max(120).optional().transform((v) => v || null),
  phone: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const e164 = toE164(v);
      if (!e164) ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number" });
      return e164;
    }),
  roleId: z.uuid("Choose a role"),
});

export const inviteMember = defineCommand({
  name: "team.invite",
  permission: "team.manage",
  input: inviteInput,
  run: async ({ tx, actor, emit }, input) => {
    const [role] = await tx.select().from(roles).where(and(eq(roles.id, input.roleId), eq(roles.organizationId, actor.organizationId)));
    if (!role) throw invalid("Choose a role", { roleId: ["Unknown role"] });
    if (role.key === "owner" && actor.roleKey !== "owner") throw forbidden("Only the owner can invite another owner.");
    assertCanGrant(actor, role.permissions);

    // Already a member? (system lookup across the user table is scoped to this org's memberships)
    const existing = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.organizationId, actor.organizationId), eq(user.email, input.email)));
    if (existing.length) throw conflict("That person is already on your team.");

    // Revoke any previous pending invite for the same email.
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.organizationId, actor.organizationId), eq(invitations.email, input.email), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));

    await assertSeat(actor.organizationId, { countInvites: true, exceptEmail: input.email });

    const token = generateToken();
    const [inv] = await tx
      .insert(invitations)
      .values({
        organizationId: actor.organizationId,
        email: input.email,
        name: input.name,
        phone: input.phone,
        roleId: role.id,
        tokenHash: hashToken(token),
        invitedBy: actor.userId,
        expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86400_000),
      })
      .returning({ id: invitations.id });
    await emit({ type: "member.invited", entityType: "invitation", entityId: inv.id, payload: { email: input.email, role: role.key } });
    return { id: inv.id, token, email: input.email, name: input.name, phone: input.phone };
  },
});

/** Invite and email. Returns the email delivery status honestly. */
export async function inviteMemberAndEmail(actor: Actor, raw: z.input<typeof inviteInput>) {
  const res = await inviteMember(actor, raw);
  if (!res.ok) return res;
  const email = await sendInviteEmail({
    orgName: actor.organizationName,
    orgId: actor.organizationId,
    email: res.data.email,
    name: res.data.name,
    inviterName: actor.userName,
    token: res.data.token,
    inviteId: res.data.id,
  });
  const inviteUrl = `${appUrl()}/invite/${res.data.token}`;
  // Text the link too, from the business's Quo number, when a mobile was given.
  let text: { status: "sent" | "queued" | "not_sent" | "failed" | null; error?: string } = { status: null };
  if (res.data.phone) {
    const body = `${actor.userName} invited you to join ${actor.organizationName} on Squall. Create your account: ${inviteUrl}`;
    const sms = await sendSms(actor, { phone: res.data.phone, body, category: "team.invitation" });
    text = sms.ok ? { status: sms.data.status, error: sms.data.error } : { status: "not_sent", error: sms.error.message };
  }
  return { ok: true as const, data: { id: res.data.id, emailStatus: email.status, emailError: email.error, textStatus: text.status, textError: text.error, inviteUrl } };
}

export const revokeInvitation = defineCommand({
  name: "team.revokeInvitation",
  permission: "team.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const res = await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.id, input.id), eq(invitations.organizationId, actor.organizationId), isNull(invitations.acceptedAt)))
      .returning({ id: invitations.id });
    if (!res.length) throw notFound("Invitation");
  },
});

/** Public: look up an invitation by token (no session). */
export async function getInvitationByToken(token: string) {
  const db = systemDb();
  const [row] = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      name: invitations.name,
      organizationId: invitations.organizationId,
      organizationName: organizations.name,
      roleName: roles.name,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
    })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .innerJoin(roles, eq(roles.id, invitations.roleId))
    .where(eq(invitations.tokenHash, hashToken(token)));
  if (!row) return null;
  const state = row.acceptedAt ? "accepted" : row.revokedAt ? "revoked" : row.expiresAt < new Date() ? "expired" : "valid";
  return { ...row, state } as const;
}

/**
 * Accept an invitation for an authenticated user whose email matches. Creates the membership atomically.
 */
export async function acceptInvitation(userId: string, userEmail: string, token: string, province?: string) {
  const db = systemDb();
  const [inv] = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.tokenHash, hashToken(token)),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    );
  if (!inv) throw precondition("This invitation is invalid or has expired.");
  if (inv.email !== userEmail.toLowerCase()) throw forbidden("This invitation was sent to a different email address.");

  await assertSeat(inv.organizationId);

  await withSystemTenant({ organizationId: inv.organizationId, userId }, async (tx) => {
    const claimed = await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invitations.id, inv.id), isNull(invitations.acceptedAt)))
      .returning({ id: invitations.id });
    if (!claimed.length) throw precondition("This invitation was already used.");
    await tx
      .insert(memberships)
      .values({ organizationId: inv.organizationId, userId, roleId: inv.roleId, status: "active", phone: inv.phone })
      .onConflictDoUpdate({
        target: [memberships.organizationId, memberships.userId],
        set: { roleId: inv.roleId, status: "active", deactivatedAt: null, ...(inv.phone ? { phone: inv.phone } : {}) },
      });
    if (province && /^[A-Z]{2}$/.test(province))
      await tx.insert(employeeProfiles).values({ organizationId: inv.organizationId, userId, province }).onConflictDoUpdate({ target: [employeeProfiles.organizationId, employeeProfiles.userId], set: { province } });
    await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, actor_user_id, payload)
      values (${inv.organizationId}, 'member.joined', 'user', ${userId}, ${userId}, ${JSON.stringify({ email: inv.email })}::jsonb)`);
  });
  await startClient(inv.organizationId);
  scheduleEventProcessing();
  return { organizationId: inv.organizationId };
}

// ---------- Members ----------

async function countActiveOwners(tx: Parameters<Parameters<typeof withSystemTenant>[1]>[0], orgId: string) {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, orgId), eq(roles.key, "owner"), eq(memberships.status, "active")));
  return n;
}

export const changeMemberRole = defineCommand({
  name: "team.changeRole",
  permission: "team.manage_roles",
  input: z.object({ membershipId: z.uuid(), roleId: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const [m] = await tx
      .select({ id: memberships.id, roleKey: roles.key, userId: memberships.userId, permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(and(eq(memberships.id, input.membershipId), eq(memberships.organizationId, actor.organizationId)));
    if (!m) throw notFound("Team member");
    const [role] = await tx.select().from(roles).where(and(eq(roles.id, input.roleId), eq(roles.organizationId, actor.organizationId)));
    if (!role) throw notFound("Role");
    if ((role.key === "owner" || m.roleKey === "owner") && actor.roleKey !== "owner") throw forbidden("Only the owner can change ownership.");
    assertCanGrant(actor, role.permissions);
    assertCanGrant(actor, m.permissions, "You can't change someone who has more access than you.");
    if (m.roleKey === "owner" && role.key !== "owner" && (await countActiveOwners(tx, actor.organizationId)) <= 1) {
      throw precondition("The business must keep at least one owner.");
    }
    await tx.update(memberships).set({ roleId: role.id }).where(eq(memberships.id, m.id));
    await emit({ type: "member.role_changed", entityType: "membership", entityId: m.id, payload: { from: m.roleKey, to: role.key } });
  },
});

export const updateMemberProfile = defineCommand({
  name: "team.updateProfile",
  permission: "team.manage",
  input: z.object({
    membershipId: z.uuid(),
    title: z.string().trim().max(80).optional().transform((v) => v || null),
    phone: z.string().trim().max(40).optional().transform((v) => v || null),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().or(z.literal("")).transform((v) => v || null),
  }),
  run: async ({ tx, actor }, input) => {
    const res = await tx
      .update(memberships)
      .set({ title: input.title, phone: input.phone, color: input.color })
      .where(and(eq(memberships.id, input.membershipId), eq(memberships.organizationId, actor.organizationId)))
      .returning({ id: memberships.id });
    if (!res.length) throw notFound("Team member");
  },
});

export const setMemberStatus = defineCommand({
  name: "team.setStatus",
  permission: "team.manage",
  input: z.object({ membershipId: z.uuid(), status: z.enum(["active", "deactivated"]) }),
  run: async ({ tx, actor, emit }, input) => {
    const [m] = await tx
      .select({ id: memberships.id, userId: memberships.userId, roleKey: roles.key, status: memberships.status, permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(and(eq(memberships.id, input.membershipId), eq(memberships.organizationId, actor.organizationId)));
    if (!m) throw notFound("Team member");
    if (m.userId === actor.userId) throw precondition("You can't deactivate yourself.");
    if (m.roleKey === "owner" && actor.roleKey !== "owner") throw forbidden("Only the owner can deactivate an owner.");
    assertCanGrant(actor, m.permissions, "You can't change someone who has more access than you.");
    if (input.status === "deactivated" && m.roleKey === "owner" && (await countActiveOwners(tx, actor.organizationId)) <= 1) {
      throw precondition("The business must keep at least one owner.");
    }
    if (m.status === input.status) return;
    if (input.status === "active") await assertSeat(actor.organizationId);
    await tx
      .update(memberships)
      .set({ status: input.status, deactivatedAt: input.status === "deactivated" ? new Date() : null })
      .where(eq(memberships.id, m.id));
    await emit({ type: input.status === "deactivated" ? "member.deactivated" : "member.reactivated", entityType: "membership", entityId: m.id, payload: { userId: m.userId } });
    return { userId: m.userId };
  },
});

/** Deactivate and sign the person out everywhere (if they have no other active business). */
export async function deactivateMember(actor: Actor, membershipId: string) {
  const res = await setMemberStatus(actor, { membershipId, status: "deactivated" });
  if (res.ok && res.data?.userId) {
    const db = systemDb();
    const [{ n }] = await db.select({ n: count() }).from(memberships).where(and(eq(memberships.userId, res.data.userId), eq(memberships.status, "active")));
    if (n === 0) await db.delete(session).where(eq(session.userId, res.data.userId));
  }
  return res;
}

// ---------- Roles ----------

const permissionList = z
  .array(z.string())
  .transform((list) => [...new Set(list.filter(isPermission))])
  .refine((l) => l.length > 0, "Choose at least one permission");

export const createRole = defineCommand({
  name: "team.createRole",
  permission: "team.manage_roles",
  input: z.object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(200).optional(),
    permissions: permissionList,
  }),
  run: async ({ tx, actor }, input) => {
    assertCanGrant(actor, input.permissions);
    const key = `custom-${slugify(input.name)}-${Math.random().toString(36).slice(2, 6)}`;
    const [row] = await tx
      .insert(roles)
      .values({ organizationId: actor.organizationId, key, name: input.name, description: input.description, permissions: input.permissions, isSystem: false })
      .returning({ id: roles.id });
    return row;
  },
});

export const updateRolePermissions = defineCommand({
  name: "team.updateRole",
  permission: "team.manage_roles",
  input: z.object({
    roleId: z.uuid(),
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(200).optional(),
    permissions: permissionList,
  }),
  run: async ({ tx, actor }, input) => {
    const [role] = await tx.select().from(roles).where(and(eq(roles.id, input.roleId), eq(roles.organizationId, actor.organizationId)));
    if (!role) throw notFound("Role");
    if (role.key === "owner") throw precondition("The Owner role always has full access.");
    assertCanGrant(actor, input.permissions);
    assertCanGrant(actor, role.permissions, "You can't change a role that has more access than you.");
    await tx.update(roles).set({ name: input.name, description: input.description, permissions: input.permissions }).where(eq(roles.id, role.id));
  },
});

export const deleteRole = defineCommand({
  name: "team.deleteRole",
  permission: "team.manage_roles",
  input: z.object({ roleId: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [role] = await tx.select().from(roles).where(and(eq(roles.id, input.roleId), eq(roles.organizationId, actor.organizationId)));
    if (!role) throw notFound("Role");
    if (role.isSystem) throw precondition("Built-in roles can't be deleted.");
    const [{ n }] = await tx.select({ n: count() }).from(memberships).where(eq(memberships.roleId, role.id));
    const [{ i }] = await tx.select({ i: count() }).from(invitations).where(and(eq(invitations.roleId, role.id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
    if (n + i > 0) throw precondition("Move everyone off this role before deleting it.");
    await tx.delete(roles).where(eq(roles.id, role.id));
  },
});

export { ALL_PERMISSIONS };

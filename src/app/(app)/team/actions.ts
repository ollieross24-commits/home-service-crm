"use server";
import { requireActor } from "@/server/auth/context";
import {
  changeMemberRole,
  createRole,
  deactivateMember,
  deleteRole,
  inviteMemberAndEmail,
  revokeInvitation,
  setMemberStatus,
  updateMemberProfile,
  updateRolePermissions,
} from "@/server/domain/team";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function inviteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd);
    const res = await inviteMemberAndEmail(actor, { email: String(o.email ?? ""), name: String(o.name ?? ""), roleId: String(o.roleId ?? "") });
    if (!res.ok) return fromResult(res);
    const msg =
      res.data.emailStatus === "sent"
        ? "Invitation sent"
        : res.data.emailStatus === "not_sent"
          ? "Invitation created. Email isn't connected, so copy the link and send it yourself."
          : `Invitation created, but the email failed: ${res.data.emailError}`;
    return { ...fromResult({ ok: true, data: res.data }, msg, "/team") };
  });
}

export async function revokeInviteAction(id: string) {
  const actor = await requireActor();
  return fromResult(await revokeInvitation(actor, { id }), "Invitation cancelled", "/team");
}

export async function changeRoleAction(membershipId: string, roleId: string) {
  const actor = await requireActor();
  return fromResult(await changeMemberRole(actor, { membershipId, roleId }), "Role updated", "/team");
}

export async function setStatusAction(membershipId: string, status: "active" | "deactivated") {
  const actor = await requireActor();
  const res = status === "deactivated" ? await deactivateMember(actor, membershipId) : await setMemberStatus(actor, { membershipId, status });
  return fromResult(res, status === "deactivated" ? "Deactivated and signed out" : "Reactivated", "/team");
}

export async function updateProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd) as Record<string, string>;
    return fromResult(await updateMemberProfile(actor, { membershipId: o.membershipId, title: o.title, phone: o.phone, color: o.color }), "Saved", "/team");
  });
}

export async function saveRoleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd);
    const perms = ([] as unknown[]).concat(o.permissions ?? []).map(String);
    const base = { name: String(o.name ?? ""), description: String(o.description ?? ""), permissions: perms };
    const res = o.roleId ? await updateRolePermissions(actor, { ...base, roleId: String(o.roleId) }) : await createRole(actor, base);
    return fromResult(res, o.roleId ? "Role updated" : "Role created", "/team");
  });
}

export async function deleteRoleAction(roleId: string) {
  const actor = await requireActor();
  return fromResult(await deleteRole(actor, { roleId }), "Role deleted", "/team");
}

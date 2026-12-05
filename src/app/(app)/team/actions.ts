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
import {
  archiveOnboardingItem,
  saveOnboardingItem,
  setOnboardingSigner,
  setRoleMenu,
} from "@/server/domain/team/hub";

export async function inviteAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd);
    const res = await inviteMemberAndEmail(actor, {
      email: String(o.email ?? ""),
      name: String(o.name ?? ""),
      phone: String(o.phone ?? ""),
      roleId: String(o.roleId ?? ""),
    });
    if (!res.ok) return fromResult(res);
    const { emailStatus, emailError, textStatus, textError } = res.data;
    const emailed = emailStatus === "sent";
    const texted = textStatus === "sent" || textStatus === "queued";
    const sentBy = [emailed && "email", texted && "text"].filter(Boolean).join(" and ");
    const problems = [
      emailStatus === "not_sent" && "email isn't connected",
      emailStatus === "failed" && `the email failed: ${emailError}`,
      textStatus && !texted && `the text wasn't sent: ${textError}`,
    ].filter(Boolean);
    const msg = !sentBy && emailStatus === "not_sent" && !textStatus
      ? "Invitation created. Email isn't connected, so copy the link and send it yourself."
      : !problems.length
      ? `Invitation sent by ${sentBy}`
      : `${sentBy ? `Invitation sent by ${sentBy}` : "Invitation created"}, but ${problems.join(", and ")}.${sentBy ? "" : " Copy the link and send it yourself."}`;
    return { ...fromResult({ ok: true, data: res.data }, msg, "/team") };
  });
}

export async function revokeInviteAction(id: string) {
  const actor = await requireActor();
  return fromResult(
    await revokeInvitation(actor, { id }),
    "Invitation cancelled",
    "/team",
  );
}

export async function changeRoleAction(membershipId: string, roleId: string) {
  const actor = await requireActor();
  return fromResult(
    await changeMemberRole(actor, { membershipId, roleId }),
    "Role updated",
    "/team",
  );
}

export async function setStatusAction(
  membershipId: string,
  status: "active" | "deactivated",
) {
  const actor = await requireActor();
  const res =
    status === "deactivated"
      ? await deactivateMember(actor, membershipId)
      : await setMemberStatus(actor, { membershipId, status });
  return fromResult(
    res,
    status === "deactivated" ? "Deactivated and signed out" : "Reactivated",
    "/team",
  );
}

export async function updateProfileAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd) as Record<string, string>;
    return fromResult(
      await updateMemberProfile(actor, {
        membershipId: o.membershipId,
        title: o.title,
        phone: o.phone,
        color: o.color,
      }),
      "Saved",
      "/team",
    );
  });
}

export async function saveRoleAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd);
    const perms = ([] as unknown[]).concat(o.permissions ?? []).map(String);
    const base = {
      name: String(o.name ?? ""),
      description: String(o.description ?? ""),
      permissions: perms,
    };
    const res = o.roleId
      ? await updateRolePermissions(actor, {
          ...base,
          roleId: String(o.roleId),
        })
      : await createRole(actor, base);
    return fromResult(res, o.roleId ? "Role updated" : "Role created", "/team");
  });
}

export async function deleteRoleAction(roleId: string) {
  const actor = await requireActor();
  return fromResult(
    await deleteRole(actor, { roleId }),
    "Role deleted",
    "/team",
  );
}

// ---------- Onboarding & menus ----------

export async function saveOnboardingItemAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd);
    const res = await saveOnboardingItem(actor, {
      id: String(o.id ?? ""),
      kind: String(o.kind ?? "task") as "agreement" | "video" | "task",
      title: String(o.title ?? ""),
      body: String(o.body ?? ""),
      url: String(o.url ?? ""),
      required: o.required === true,
    });
    return fromResult(res, "Saved", ["/team", "/onboarding"]);
  });
}

export async function archiveOnboardingItemAction(id: string) {
  const actor = await requireActor();
  return fromResult(await archiveOnboardingItem(actor, { id }), "Removed", [
    "/team",
    "/onboarding",
  ]);
}

export async function setSignerAction(
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requireActor();
    const o = formObject(fd);
    return fromResult(
      await setOnboardingSigner(actor, {
        name: String(o.name ?? ""),
        title: String(o.title ?? ""),
      }),
      "Company signature saved",
      "/team",
    );
  });
}

export async function setRoleMenuAction(
  roleKey: string,
  items: string[] | null,
) {
  const actor = await requireActor();
  return fromResult(
    await setRoleMenu(actor, { roleKey, items }),
    items ? "Menu saved" : "Menu reset",
    "/team",
  );
}

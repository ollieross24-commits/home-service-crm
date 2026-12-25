import { hasPermission, type Permission } from "@/server/auth/permissions";
import { forbidden } from "./errors";

/** Who is performing an operation, in which organization, with which permissions. */
export type Actor = {
  type: "user" | "api_key" | "system";
  userId: string | null;
  userName: string;
  userEmail: string | null;
  organizationId: string;
  organizationName: string;
  timezone: string;
  currency: string;
  membershipId: string | null;
  roleKey: string | null;
  roleName: string | null;
  permissions: readonly string[];
  /** Business types the organization runs (decides which modules show). */
  industries?: readonly string[];
  /** Only works with their own prospects, because the business switched that on and they can't see reports. */
  ownProspectsOnly?: boolean;
};

export function can(actor: Actor, perm: Permission): boolean {
  return hasPermission(actor.permissions, perm);
}

export function canAny(actor: Actor, perms: Permission[]): boolean {
  return perms.some((p) => can(actor, p));
}

export function assertCan(actor: Actor, perm: Permission | Permission[]) {
  const list = Array.isArray(perm) ? perm : [perm];
  if (!canAny(actor, list)) throw forbidden();
}

export function systemActor(org: { id: string; name: string; timezone: string; currency: string }): Actor {
  return {
    type: "system",
    userId: null,
    userName: "System",
    userEmail: null,
    organizationId: org.id,
    organizationName: org.name,
    timezone: org.timezone,
    currency: org.currency,
    membershipId: null,
    roleKey: null,
    roleName: null,
    permissions: ["*"],
  };
}

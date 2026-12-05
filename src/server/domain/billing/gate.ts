import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations, vendingMachines, vendingSites } from "@/server/db/schema";
import { billingReady } from "@/server/integrations/billing";
import type { Actor } from "../_core/actor";
import { DomainError } from "../_core/errors";

/**
 * What a business can still do once its free trial is over and it hasn't subscribed.
 *
 * Everything stays visible: the dashboard, records, reports. Saving changes needs the plan, except:
 * - billing, notifications and the business's own settings (so they can subscribe and tidy up), and
 * - vending: one location stays free for good, with its machines, stock, visits, revenue and margins.
 *
 * Demo businesses and the platform owner's own businesses are exempt and never limited.
 */

const ALWAYS = ["billing.", "notifications.", "organizations."];

/** Vending commands that work on the free location, and how to tell which location a call touches. */
const VENDING_FREE: Record<string, "site" | "machine" | "machineOrSite" | "none"> = {
  "vending.saveSite": "site",
  "vending.saveMachine": "machineOrSite",
  "vending.setMachineStatus": "machine",
  "vending.saveSlots": "machine",
  "vending.recordVisit": "machine",
  "vending.addRevenue": "machine",
  "vending.saveProduct": "none",
  "vending.receiveStock": "none",
  "vending.adjustStock": "none",
  "vending.resolveReport": "none",
};

/** A business Squall staff have suspended: people can sign in and look, but nothing can be changed. */
export class Suspended extends DomainError {
  constructor(reason: string | null) {
    super("FORBIDDEN", `This business is suspended by Squall${reason ? `: ${reason}` : ""}. Contact Squall support to sort it out.`);
  }
}

export class PlanRequired extends DomainError {
  constructor(message: string) {
    super("PRECONDITION", message);
  }
}

let readyCache: { at: number; v: boolean } | null = null;
async function enforced() {
  if (readyCache && Date.now() - readyCache.at < 60_000) return readyCache.v;
  const v = await billingReady().catch(() => false);
  readyCache = { at: Date.now(), v };
  return v;
}

/** True when the business is past its trial (or cancelled) and subscriptions are switched on. */
export async function planLocked(organizationId: string): Promise<boolean> {
  const [o] = await systemDb()
    .select({ status: organizations.billingStatus, trialEndsAt: organizations.trialEndsAt, parentId: organizations.billingParentId })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  // An extra business follows the subscription of the business that pays for it.
  if (o?.status === "addon") return o.parentId ? planLocked(o.parentId) : enforced();
  if (!o || o.status === "exempt" || o.status === "comped" || o.status === "active" || o.status === "past_due") return false;
  if (o.status === "trialing" && (!o.trialEndsAt || o.trialEndsAt > new Date())) return false;
  return enforced();
}

/** The one vending location that stays free: the first one they added. */
export async function freeVendingSite(organizationId: string) {
  const [s] = await systemDb()
    .select({ id: vendingSites.id })
    .from(vendingSites)
    .where(eq(vendingSites.organizationId, organizationId))
    .orderBy(asc(vendingSites.createdAt), asc(vendingSites.id))
    .limit(1);
  return s?.id ?? null;
}

async function machineSite(organizationId: string, machineId: unknown) {
  if (typeof machineId !== "string") return undefined;
  const [m] = await systemDb()
    .select({ siteId: vendingMachines.siteId })
    .from(vendingMachines)
    .where(and(eq(vendingMachines.id, machineId), eq(vendingMachines.organizationId, organizationId)));
  return m ? m.siteId : undefined;
}

const NEED_PLAN = "Your free trial has ended. Subscribe to keep adding and changing things; everything you've entered is still here to look at.";
const VENDING_LIMIT = "The free plan covers one vending location. Subscribe to add more locations, routes and payouts.";

/** Throws when a command needs the plan. Called before every command a person runs. */
export async function assertPlanAllows(actor: Actor, command: string, input: unknown) {
  if (actor.type === "system") return;
  const [org] = await systemDb().select({ at: organizations.suspendedAt, reason: organizations.suspendedReason }).from(organizations).where(eq(organizations.id, actor.organizationId));
  if (org?.at) throw new Suspended(org.reason);
  if (ALWAYS.some((p) => command.startsWith(p))) return;
  if (!(await planLocked(actor.organizationId))) return;
  const scope = VENDING_FREE[command];
  if (!scope) throw new PlanRequired(command.startsWith("vending.") ? VENDING_LIMIT : NEED_PLAN);
  if (scope === "none") return;
  const free = await freeVendingSite(actor.organizationId);
  const i = (input ?? {}) as Record<string, unknown>;
  if (scope === "site") {
    // Editing the free location, or adding the first one.
    if (i.id ? i.id === free : !free) return;
    throw new PlanRequired(VENDING_LIMIT);
  }
  if (scope === "machineOrSite") {
    // A machine for the free location, or one kept in storage.
    const target = i.siteId ?? null;
    const current = i.id ? await machineSite(actor.organizationId, i.id) : null;
    if ((target === null || target === free) && (current === null || current === free || current === undefined)) return;
    throw new PlanRequired(VENDING_LIMIT);
  }
  const site = await machineSite(actor.organizationId, i.machineId ?? i.id);
  if (site === free || site === null) return;
  throw new PlanRequired(VENDING_LIMIT);
}


/** Tests switch subscriptions on and off; forget the cached answer. */
export function resetPlanGateForTests() {
  readyCache = null;
}

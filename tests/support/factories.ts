import type { Industry } from "@/lib/industries";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { loadActor } from "@/server/auth/context";
import type { Actor } from "@/server/domain/_core/actor";

let n = 0;

export async function createUser(name = "Test User", email?: string) {
  n++;
  const [u] = await systemDb()
    .insert(user)
    .values({ name, email: (email ?? `user${n}-${Date.now()}@example.com`).toLowerCase(), emailVerified: true })
    .returning();
  return u;
}

export async function actorFor(userId: string, orgId?: string): Promise<Actor> {
  const a = await loadActor(userId, orgId);
  if (!a) throw new Error("no active membership");
  const [u] = await systemDb().select().from(user).where(eq(user.id, userId));
  return { ...a, userName: u.name, userEmail: u.email };
}

/** Creates a business with an owner and returns the owner's actor. */
export async function createOrgWithOwner(name = "Test Washes", industries: Industry[] = ["exterior_cleaning"]) {
  const owner = await createUser(`${name} Owner`);
  const { organizationId } = await setupOrganization(owner.id, { name, province: "PE", timezone: "America/Halifax", industries });
  return { owner, organizationId, actor: await actorFor(owner.id, organizationId) };
}

/** Drizzle wraps Postgres errors; assert on the underlying database message. */
export async function expectDbError(p: Promise<unknown>, re: RegExp) {
  try {
    await p;
  } catch (e) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err.message ?? ""} ${err.cause?.message ?? ""}`;
    if (!re.test(msg)) throw new Error(`Expected DB error matching ${re}, got: ${msg}`);
    return;
  }
  throw new Error(`Expected DB error matching ${re}, but the operation succeeded`);
}

import { TZDate } from "@date-fns/tz";
import { peiStatutoryHolidays } from "@/lib/holidays";
import { and as dAnd, eq as dEq } from "drizzle-orm";
import { roles as rolesT } from "@/server/db/schema";
import { inviteMember, acceptInvitation } from "@/server/domain/team";

/** A weekday at `hour`:00 Halifax time, at least `minDaysAhead` days out, skipping PEI holidays. */
export function businessSlot(minDaysAhead = 3, hour = 10): Date {
  const d = new TZDate(Date.now(), "America/Halifax");
  d.setDate(d.getDate() + minDaysAhead);
  d.setHours(hour, 0, 0, 0);
  const hol = new Set([...peiStatutoryHolidays(d.getFullYear()), ...peiStatutoryHolidays(d.getFullYear() + 1)].map((h) => h.date));
  const ymd = () => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  while (d.getDay() === 0 || d.getDay() === 6 || hol.has(ymd())) d.setDate(d.getDate() + 1);
  return new Date(d.getTime());
}

/** Adds an active member with a system role and returns their actor. */
export async function addMember(owner: Actor, roleKey: string, name: string) {
  const [role] = await systemDb().select().from(rolesT).where(dAnd(dEq(rolesT.organizationId, owner.organizationId), dEq(rolesT.key, roleKey)));
  const email = `${name.toLowerCase().replace(/\s+/g, ".")}.${Math.random().toString(36).slice(2, 7)}@example.com`;
  const inv = await inviteMember(owner, { email, roleId: role.id, name });
  if (!inv.ok) throw new Error(inv.error.message);
  const u = await createUser(name, email);
  await acceptInvitation(u.id, u.email, inv.data.token);
  return { user: u, actor: await actorFor(u.id, owner.organizationId) };
}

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
export async function createOrgWithOwner(name = "Test Washes") {
  const owner = await createUser(`${name} Owner`);
  const { organizationId } = await setupOrganization(owner.id, { name, province: "PE", timezone: "America/Halifax" });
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

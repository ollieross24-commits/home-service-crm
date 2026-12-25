import "server-only";
import { z } from "zod";
import { and, asc, eq, sql } from "drizzle-orm";
import { outboundSaved } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { isWebAddress, type Saved } from "@/lib/saved-details";
import { slugify } from "@/lib/utils";
import { defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { agencyQuery, assertAgency } from "./gate";

/**
 * Saved details: words written once and used in many places. They're filled in when a message goes out or a page is
 * opened, so changing one here changes it everywhere that isn't sent yet.
 */

const V = outboundSaved;
const MOST = 100;

export const listSaved = (actor: Actor) => agencyQuery(actor, "leads.view", (tx) => tx.select({ id: V.id, name: V.name, key: V.key, value: V.value }).from(V).where(eq(V.organizationId, actor.organizationId)).orderBy(asc(V.name)));

/** By key, for filling in words. `tx` can be the system connection, so the business is always named. */
export async function savedOf(tx: Tx, organizationId: string): Promise<Saved> {
  return Object.fromEntries((await tx.select({ key: V.key, value: V.value }).from(V).where(eq(V.organizationId, organizationId))).map((r) => [r.key, r.value]));
}
/** The same for a page that anybody can open. */
export const publicSaved = (organizationId: string) => savedOf(systemDb() as unknown as Tx, organizationId);

/** Where a saved detail is used, by name. `asButton` looks only for buttons that lead to it. */
async function usedIn(tx: Tx, organizationId: string, key: string, asButton = false): Promise<string[]> {
  // The key is only ever a-z, 0-9 and _, so it can go into the pattern as it is.
  const tag = `${asButton ? "\\]\\(" : ""}\\{\\{\\s*saved\\.${key}\\s*\\}\\}`;
  const rows = await tx.execute<{ name: string }>(sql`
    select name from (
      select 1 as n, name from outbound_workflows w where organization_id = ${organizationId} and (steps::text ~* ${tag} or exists (select 1 from outbound_workflow_runs r where r.workflow_id = w.id and r.status = 'active' and r.steps::text ~* ${tag}))
      union all select 2, name from outbound_pages where organization_id = ${organizationId} and (blocks::text || form::text) ~* ${tag}
      union all select 3, title from outbound_scripts where organization_id = ${organizationId} and (title || ' ' || body) ~* ${tag}
      union all select 4, name from outbound_proposal_templates where organization_id = ${organizationId} and (title || ' ' || body::text) ~* ${tag}
      union all select 5, 'a message that still has to go out' where exists (select 1 from outbound_messages where organization_id = ${organizationId} and status = 'scheduled' and (coalesce(subject, '') || ' ' || body) ~* ${tag})
    ) x order by n, name limit 5`);
  return rows.map((r) => r.name);
}
const listed = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} and more` : names.join(", "));

/** Changing one changes what everybody's workflows and pages say. */
function assertMayChange(actor: Pick<Actor, "ownProspectsOnly">) {
  if (actor.ownProspectsOnly) throw precondition("Saved details are used in everybody's messages. Ask somebody who sees all prospects to change one.");
}

export const saveSaved = defineCommand({
  name: "outbound.saveSaved",
  permission: "leads.edit",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, "Name it").max(60),
    value: z.string().trim().min(1, "Write what it says").max(1000).refine((v) => !v.includes("{{"), "Leave out other fill-ins. They don't work inside a saved detail"),
  }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    assertMayChange(actor);
    const org = actor.organizationId;
    if (v.id) {
      const [was] = await tx.select().from(V).where(and(eq(V.id, v.id), eq(V.organizationId, org))).for("update");
      if (!was) throw notFound("Saved detail");
      if (isWebAddress(was.value) && !isWebAddress(v.value)) {
        const at = await usedIn(tx, org, was.key, true);
        if (at.length) throw invalid(`A button leads here, so it has to stay a full web address. It's in: ${listed(at)}.`, { value: ["Use a full web address, starting with https://"] });
      }
      await tx.update(V).set({ name: v.name, value: v.value }).where(eq(V.id, v.id));
      return { id: was.id, key: was.key };
    }
    const taken = new Set((await tx.select({ key: V.key }).from(V).where(eq(V.organizationId, org))).map((r) => r.key));
    if (taken.size >= MOST) throw precondition(`You have ${MOST} saved details. Delete one first.`);
    const base = slugify(v.name.replace(/['’]/g, "")).replaceAll("-", "_").replace(/[^a-z0-9_]/g, "").slice(0, 40) || "detail";
    let key = base;
    for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
    const [r] = await tx.insert(V).values({ organizationId: org, name: v.name, value: v.value, key }).returning({ id: V.id, key: V.key });
    return r;
  },
});

export const deleteSaved = defineCommand({
  name: "outbound.deleteSaved",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    assertMayChange(actor);
    const [r] = await tx.select({ key: V.key }).from(V).where(and(eq(V.id, id), eq(V.organizationId, actor.organizationId))).for("update");
    if (!r) throw notFound("Saved detail");
    const at = await usedIn(tx, actor.organizationId, r.key);
    if (at.length) throw precondition(`It's still used in: ${listed(at)}. Take it out there first.`);
    await tx.delete(V).where(eq(V.id, id));
  },
});

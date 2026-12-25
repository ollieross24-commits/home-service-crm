import "server-only";
import { z } from "zod";
import { and, asc, eq, isNull } from "drizzle-orm";
import { outboundFileRequests, outboundProspects } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { askedFor, askedProblem } from "@/lib/file-requests";
import type { Actor } from "../_core/actor";
import { defineCommand } from "../_core/command";
import { invalid, notFound, precondition } from "../_core/errors";
import { assertAgency, getProspect, recordActivity, type Prospect } from "./gate";

/** What a client still has to send. It waits on their page (portal.ts) until a file comes in for it. */
const Q = outboundFileRequests;
const MAX_OPEN = 30;

export const openRequests = (tx: Tx, organizationId: string, prospectId: string) =>
  tx.select({ id: Q.id, what: Q.what, at: Q.createdAt }).from(Q).where(and(eq(Q.organizationId, organizationId), eq(Q.prospectId, prospectId), isNull(Q.doneAt))).orderBy(asc(Q.createdAt), asc(Q.what)).limit(MAX_OPEN);

/** Adds what they aren't asked for already, and returns that. */
export async function addRequests(tx: Tx, actor: Pick<Actor, "organizationId" | "userId">, p: Pick<Prospect, "id">, what: string[]): Promise<string[]> {
  // One at a time per client, so two people asking at once don't ask for the same thing twice.
  await tx.select({ id: outboundProspects.id }).from(outboundProspects).where(and(eq(outboundProspects.id, p.id), eq(outboundProspects.organizationId, actor.organizationId))).for("update");
  const open = await openRequests(tx, actor.organizationId, p.id);
  const has = new Set(open.map((o) => o.what.toLowerCase()));
  const fresh = what.filter((w) => !has.has(w.toLowerCase()));
  if (!fresh.length) return [];
  if (open.length + fresh.length > MAX_OPEN) throw precondition(`They already have ${open.length} things to send. Take some off first.`);
  // A moment apart, so they stay in the order somebody wrote them.
  const now = Date.now();
  await tx.insert(Q).values(fresh.map((w, i) => ({ organizationId: actor.organizationId, prospectId: p.id, what: w, createdBy: actor.userId, createdAt: new Date(now + i) })));
  await recordActivity(tx, actor, p.id, { kind: "portal", title: fresh.length === 1 ? `Asked for a file: ${fresh[0]}` : `Asked for ${fresh.length} files`, detail: fresh.length === 1 ? null : fresh.join("\n") });
  return fresh;
}

export const askForFiles = defineCommand({
  name: "outbound.askForFiles",
  permission: "leads.edit",
  input: z.object({ prospectId: z.uuid(), what: z.string().max(4000) }),
  run: async ({ tx, actor }, v) => {
    await assertAgency(tx, actor);
    const what = askedFor(v.what);
    const bad = askedProblem(what);
    if (bad) throw invalid(bad, { what: [bad] });
    const p = await getProspect(tx, actor, v.prospectId);
    if (p.portalOff) throw precondition("Their client page is off, so they couldn't send anything. Turn it on first.");
    const added = await addRequests(tx, actor, p, what);
    if (!added.length) throw precondition(what.length === 1 ? "You're waiting for that already." : "You're waiting for all of those already.");
    return { added };
  },
});

/** Not needed any more. */
export const dropFileRequest = defineCommand({
  name: "outbound.dropFileRequest",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    const [r] = await tx.select().from(Q).where(and(eq(Q.id, id), eq(Q.organizationId, actor.organizationId)));
    if (!r) throw notFound("Request");
    await getProspect(tx, actor, r.prospectId);
    await tx.delete(Q).where(eq(Q.id, r.id));
    await recordActivity(tx, actor, r.prospectId, { kind: "portal", title: `No longer asking for: ${r.what}` });
    return { prospectId: r.prospectId };
  },
});

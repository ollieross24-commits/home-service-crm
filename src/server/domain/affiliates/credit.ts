import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { affiliatePrograms, affiliateReferrals, affiliates, outboundProspects } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { CODE } from "@/lib/affiliates";
import { recordActivity } from "../outbound/gate";

const A = affiliates;
const R = affiliateReferrals;

/** The affiliate behind a code, if their link counts right now. */
async function byCode(tx: Tx, organizationId: string, code: string | null | undefined) {
  if (!code || !CODE.test(code)) return null;
  const [f] = await tx
    .select({ a: A, terms: affiliatePrograms.terms })
    .from(A)
    .innerJoin(affiliatePrograms, eq(affiliatePrograms.organizationId, A.organizationId))
    .where(and(eq(A.code, code), eq(A.organizationId, organizationId), eq(A.status, "active")));
  return f ? { ...f.a, deal: f.a.terms ?? f.terms } : null;
}

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const samePhone = (a: string | null | undefined, b: string | null | undefined) => {
  const [x, y] = [a, b].map((v) => (v ?? "").replace(/\D/g, "").slice(-10));
  return x.length === 10 && x === y;
};

/**
 * Credits an affiliate with a prospect who just turned up for the first time. Somebody already on file was the
 * agency's own, and nobody earns by sending themselves.
 */
export async function creditProspect(tx: Tx, organizationId: string, p: { id: string; email: string | null; phone: string | null }, code: string | null | undefined) {
  const a = await byCode(tx, organizationId, code);
  if (!a || same(a.email, p.email) || samePhone(a.phone, p.phone)) return false;
  await tx.insert(R).values({ organizationId, affiliateId: a.id, prospectId: p.id, terms: a.deal });
  await recordActivity(tx, { organizationId, userId: null }, p.id, { kind: "referral", title: `Sent by ${a.name}`, link: `/outbound/affiliates/${a.id}` });
  return true;
}

/**
 * Credits whoever brought in a new client. The first affiliate to send them as a prospect wins over the link they
 * happened to sign up from.
 */
export async function creditClient(tx: Tx, organizationId: string, c: { accountId: string; email: string | null; prospectId?: string | null }, code?: string | null) {
  const open = and(eq(R.organizationId, organizationId), isNull(R.clientAccountId), isNull(R.endedAt));
  const [earlier] = c.prospectId
    ? await tx.select({ id: R.id }).from(R).where(and(open, eq(R.prospectId, c.prospectId))).orderBy(R.createdAt).limit(1)
    : c.email
      ? await tx.select({ id: R.id }).from(R).innerJoin(outboundProspects, eq(outboundProspects.id, R.prospectId)).where(and(open, sql`lower(${outboundProspects.email}) = ${c.email.toLowerCase()}`)).orderBy(R.createdAt).limit(1)
      : [];
  if (earlier) {
    await tx.update(R).set({ clientAccountId: c.accountId }).where(eq(R.id, earlier.id));
    return true;
  }
  const a = await byCode(tx, organizationId, code);
  if (!a || same(a.email, c.email)) return false;
  await tx.insert(R).values({ organizationId, affiliateId: a.id, clientAccountId: c.accountId, terms: a.deal });
  return true;
}

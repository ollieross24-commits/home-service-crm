import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { organizations, outboundPayRequests, outboundProposals } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { appUrl } from "@/lib/app-url";
import { signId } from "@/server/security/signed";

// On their own, because messages, orders, proposals and payment requests need them and also need each other.
const A = outboundPayRequests;

/** The path of a request's page, for coming back to it on whatever address somebody is on. */
export const payPath = (requestId: string) => `/p/pay/${signId("pay", requestId)}`;
export const payUrl = (requestId: string) => `${appUrl()}${payPath(requestId)}`;

export const proposalUrl = (id: string) => `${appUrl()}/p/proposal/${signId("proposal", id)}`;

/** What {{payment_link}} becomes: the newest request they haven't paid. Without one the message isn't sent. */
export async function paymentLink(tx: Tx, p: { id: string; organizationId: string }) {
  const [r] = await tx.select({ id: A.id }).from(A).where(and(eq(A.organizationId, p.organizationId), eq(A.prospectId, p.id), eq(A.status, "open"))).orderBy(desc(A.createdAt)).limit(1);
  return r ? payUrl(r.id) : null;
}

/** What {{proposal_link}} becomes: the newest proposal they can still sign. */
export async function proposalLink(tx: Tx, p: { id: string; organizationId: string }) {
  const R = outboundProposals;
  const [r] = await tx
    .select({ id: R.id })
    .from(R)
    .innerJoin(organizations, eq(organizations.id, R.organizationId))
    .where(and(eq(R.organizationId, p.organizationId), eq(R.prospectId, p.id), eq(R.status, "sent"), sql`(${R.validUntil} is null or ${R.validUntil} >= (now() at time zone ${organizations.timezone})::date)`))
    .orderBy(desc(R.sentAt))
    .limit(1);
  return r ? proposalUrl(r.id) : null;
}

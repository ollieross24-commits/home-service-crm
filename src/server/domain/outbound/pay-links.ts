import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { outboundPayRequests } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { appUrl } from "@/lib/app-url";
import { signId } from "@/server/security/signed";

// On its own, because messages, orders and payment requests all need it and also need each other.
const A = outboundPayRequests;

/** The path of a request's page, for coming back to it on whatever address somebody is on. */
export const payPath = (requestId: string) => `/p/pay/${signId("pay", requestId)}`;
export const payUrl = (requestId: string) => `${appUrl()}${payPath(requestId)}`;

/** What {{payment_link}} becomes: the newest request they haven't paid. Without one the message isn't sent. */
export async function paymentLink(tx: Tx, p: { id: string; organizationId: string }) {
  const [r] = await tx.select({ id: A.id }).from(A).where(and(eq(A.organizationId, p.organizationId), eq(A.prospectId, p.id), eq(A.status, "open"))).orderBy(desc(A.createdAt)).limit(1);
  return r ? payUrl(r.id) : null;
}

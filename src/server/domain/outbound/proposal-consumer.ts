import "server-only";
import { registerConsumer } from "@/server/events/registry";
import { proposalPaid } from "./proposals";

/** A new consumer sees every old event, so only fresh payments count. */
registerConsumer({
  name: "outbound-proposals.paid",
  types: ["payment.received"],
  handle: async (e) => {
    const { invoiceId, amountCents } = e.payload as { invoiceId?: string; amountCents?: number };
    if (!invoiceId || !amountCents || Date.now() - e.occurredAt.getTime() > 3 * 24 * 3600 * 1000) return "skipped";
    return (await proposalPaid(e.organizationId, invoiceId, Number(amountCents))) ? undefined : "skipped";
  },
});

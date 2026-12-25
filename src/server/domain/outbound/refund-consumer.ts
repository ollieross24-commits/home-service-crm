import "server-only";
import { registerConsumer } from "@/server/events/registry";
import { moneyBack } from "./orders";

/** A new consumer sees every old event, so only fresh refunds count. */
registerConsumer({
  name: "outbound-refunds",
  types: ["payment.refunded"],
  handle: async (e) => {
    if (!e.entityId || Date.now() - e.occurredAt.getTime() > 3 * 24 * 3600 * 1000) return "skipped";
    return (await moneyBack(e.organizationId, e.entityId, Number((e.payload as { amountCents?: number }).amountCents ?? 0))) ? undefined : "skipped";
  },
});

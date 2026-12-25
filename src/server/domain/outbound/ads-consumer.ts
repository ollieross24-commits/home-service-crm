import "server-only";
import { registerConsumer } from "@/server/events/registry";
import { noteAdResult } from "./ads";

/** A new consumer sees every old event, so only what's fresh counts. */
registerConsumer({
  name: "outbound-ads",
  types: ["outbound.booked", "outbound.deal_won", "outbound.order_paid"],
  handle: async (e) => {
    if (!e.entityId || Date.now() - e.occurredAt.getTime() > 3 * 24 * 3600 * 1000) return "skipped";
    const p = (e.payload ?? {}) as { prospectId?: string; bookingId?: string; orderId?: string };
    const [goal, who, ref] = e.type === "outbound.booked" ? (["booked", e.entityId, p.bookingId] as const) : e.type === "outbound.deal_won" ? (["won", p.prospectId, e.entityId] as const) : (["bought", e.entityId, p.orderId] as const);
    return who && ref && (await noteAdResult(e.organizationId, who, goal, ref, e.occurredAt)) ? undefined : "skipped";
  },
});

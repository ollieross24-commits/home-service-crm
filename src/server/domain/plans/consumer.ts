import "server-only";
import { registerConsumer } from "@/server/events/registry";
import { onPlanJobEvent } from "./index";

registerConsumer({
  name: "plans.visit_tracking",
  types: ["job.completed", "job.cancelled", "job.reopened"],
  handle: async (e) => {
    if (!e.entityId) return "skipped";
    const r = await onPlanJobEvent(e.organizationId, e.entityId, e.type);
    return r === "skipped" ? "skipped" : undefined;
  },
});

import "server-only";
import { registerConsumer } from "@/server/events/registry";

registerConsumer({
  name: "canvassing.pin_new_lead",
  types: ["lead.created"],
  handle: async (e) => {
    if (!e.entityId) return "skipped";
    const { pinLead } = await import("./lead-pins");
    return (await pinLead(e.organizationId, e.entityId)) === "skipped" ? "skipped" : undefined;
  },
});

import "server-only";
import { registerConsumer } from "@/server/events/registry";

registerConsumer({
  name: "lead_response.new_lead",
  types: ["lead.created"],
  handle: async (e) => {
    const { onNewLead } = await import("./index");
    return (await onNewLead(e)) === "skipped" ? "skipped" : undefined;
  },
});

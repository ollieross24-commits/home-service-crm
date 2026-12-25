import "server-only";
import { registerConsumer } from "@/server/events/registry";
import { TRIGGER_INFO } from "@/lib/outbound-workflows";
import { onWorkflowEvent } from "./workflows";

registerConsumer({
  name: "outbound-workflows",
  types: [...new Set(Object.values(TRIGGER_INFO).flatMap((t) => (t.event ? [t.event] : [])))],
  handle: async (e) => ((await onWorkflowEvent(e)) ? undefined : "skipped"),
});

import "server-only";
import { registerConsumer } from "@/server/events/registry";
import { AUTOMATION_EVENT_TYPES, scheduleFromEvent } from "./engine";

registerConsumer({
  name: "automations.schedule",
  types: AUTOMATION_EVENT_TYPES,
  handle: async (e) => (await scheduleFromEvent({ organizationId: e.organizationId, type: e.type, entityId: e.entityId, occurredAt: e.occurredAt, actorUserId: e.actorUserId })) ?? undefined,
});

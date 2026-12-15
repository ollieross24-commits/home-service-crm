import "server-only";
import { registerConsumer } from "@/server/events/registry";

/**
 * Only leads that come in from now on. Without this the first run would pin every lead ever made
 * (old, lost, converted) and look each one up at once.
 */
export const PIN_LEADS_FROM = new Date("2026-12-03T00:00:00Z");

registerConsumer({
  name: "canvassing.pin_new_lead",
  types: ["lead.created"],
  handle: async (e) => {
    if (!e.entityId || e.occurredAt < PIN_LEADS_FROM) return "skipped";
    const { pinLead } = await import("./lead-pins");
    return (await pinLead(e.organizationId, e.entityId)) === "skipped" ? "skipped" : undefined;
  },
});

registerConsumer({
  name: "canvassing.pin_imported_lead",
  types: ["lead.imported"],
  handle: async (e) => {
    if (!e.entityId || e.occurredAt < PIN_LEADS_FROM) return "skipped";
    const { pinLead } = await import("./lead-pins");
    return (await pinLead(e.organizationId, e.entityId)) === "skipped" ? "skipped" : undefined;
  },
});

registerConsumer({
  name: "canvassing.sync_lead_pin",
  types: ["lead.updated"],
  handle: async (e) => {
    if (!e.entityId || e.occurredAt < PIN_LEADS_FROM) return "skipped";
    if (!(e.payload as { addressChanged?: boolean } | null)?.addressChanged) return "skipped";
    const { syncLeadPin } = await import("./lead-pins");
    return (await syncLeadPin(e.organizationId, e.entityId)) === "skipped" ? "skipped" : undefined;
  },
});

/** Only jobs booked from now on: replaying every old job would look up every old address at once. */
const PIN_JOBS_FROM = new Date("2026-12-15T00:00:00Z");

registerConsumer({
  name: "weather.pin_job_address",
  types: ["job.created"],
  handle: async (e) => {
    if (!e.entityId || e.occurredAt < PIN_JOBS_FROM) return "skipped";
    const { pinJobAddress } = await import("../weather/pins");
    await pinJobAddress(e.organizationId, e.entityId);
  },
});

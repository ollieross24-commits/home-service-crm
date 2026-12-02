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

registerConsumer({
  name: "plans.file_signed_agreement",
  types: ["service_plan.signed"],
  handle: async (e) => {
    if (!e.entityId) return "skipped";
    const { fileSignedAgreement } = await import("./agreement-pdf");
    return fileSignedAgreement(e.organizationId, e.entityId);
  },
});

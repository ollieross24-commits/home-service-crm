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

registerConsumer({
  name: "staff_agreements.send_signed_copy",
  types: ["staff_agreement.signed"],
  handle: async (e) => {
    if (!e.entityId) return "skipped";
    const { emailSignedStaffCopy } = await import("../staff-agreements");
    return emailSignedStaffCopy(e.entityId);
  },
});

registerConsumer({
  name: "plans.send_signed_copy",
  types: ["service_plan.signed"],
  handle: async (e) => {
    if (!e.entityId) return "skipped";
    // A new consumer sees every historical event. Only mail customers who signed just now, never past signers.
    if (Date.now() - new Date(e.occurredAt).getTime() > 6 * 60 * 60 * 1000) return "skipped";
    const { emailSignedPlanCopy } = await import("./agreement-pdf");
    return emailSignedPlanCopy(e.organizationId, e.entityId);
  },
});

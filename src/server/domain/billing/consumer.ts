import "server-only";
import { registerConsumer } from "@/server/events/registry";

/** When people join or leave, move a running Squall subscription to the plan for the new team size. */
registerConsumer({
  name: "billing.sync_plan",
  types: ["member.joined", "member.deactivated", "member.reactivated"],
  handle: async (e) => {
    const { syncPlan } = await import("./index");
    return (await syncPlan(e.organizationId)) ? undefined : "skipped";
  },
});

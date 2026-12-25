import "server-only";
// Import modules that register event consumers here so the processor always loads them.
import "@/server/domain/notifications/consumer";
import "@/server/domain/plans/consumer";
import "@/server/automations/consumer";
import "@/server/domain/canvassing/consumer";
import "@/server/domain/billing/consumer";
import "@/server/domain/lead-response/consumer";
import "@/server/domain/referrals/consumer";
import "@/server/domain/outbound/workflow-consumer";
import "@/server/domain/outbound/proposal-consumer";

import "server-only";
// Import modules that register event consumers here so the processor always loads them.
import "@/server/domain/notifications/consumer";
import "@/server/domain/plans/consumer";
import "@/server/automations/consumer";
import "@/server/domain/canvassing/consumer";
import "@/server/domain/billing/consumer";
import "@/server/domain/lead-response/consumer";
import "@/server/domain/referrals/consumer";
// Before the workflows, so they hear about a refund in the same round.
import "@/server/domain/outbound/refund-consumer";
import "@/server/domain/outbound/workflow-consumer";
import "@/server/domain/outbound/proposal-consumer";
import "@/server/domain/outbound/ads-consumer";

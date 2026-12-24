import "server-only";
import { aiReady } from "@/server/domain/ai";
import { can, type Actor } from "@/server/domain/_core/actor";
import { hookOf } from "@/server/domain/social";
import { trackingUrl } from "@/server/domain/marketing/tracking";
import { isServiceBusiness } from "@/lib/industries";
import { shiftIsoDay, todayIso } from "@/lib/dates";
import type { Network } from "@/lib/social";

/** What the editor needs besides the post itself. */
export async function editorProps(actor: Actor, links: Partial<Record<Network, string>>) {
  const [hook, ai] = await Promise.all([hookOf(actor.organizationId), aiReady(actor.organizationId)]);
  return {
    hook: hook && { service: hook.service, networks: hook.networks },
    canAuto: can(actor, "marketing.send"),
    ai,
    service: isServiceBusiness(actor.industries),
    jobs: can(actor, "jobs.view") && isServiceBusiness(actor.industries),
    quoteLinks: Object.fromEntries(Object.entries(links).map(([n, code]) => [n, trackingUrl(code)])) as Partial<Record<Network, string>>,
    quoteSample: trackingUrl("abc1234"),
    business: actor.organizationName,
    now: `${shiftIsoDay(todayIso(actor.timezone), 1)}T10:00`,
  };
}

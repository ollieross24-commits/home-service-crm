import "server-only";
import { rateLimit } from "@/server/security/rate-limit";

/**
 * Things that happen at a set time (scheduled messages, workflow waits, reminders). The host's own timer may only run
 * once a day, so every page view and saved change also checks, at most once a minute between all of them. A free
 * outside timer calling /api/cron/events every five minutes keeps it on time when nobody is using Squall.
 */
export async function runTimed(now = new Date()) {
  const { processDueMessages } = await import("@/server/domain/outbound/messages");
  const { processDueRuns, startTimed } = await import("@/server/domain/outbound/workflows");
  const { processDuePosts } = await import("@/server/domain/social/due");
  const { processReportMail } = await import("@/server/domain/outbound/report-mail");
  const { refreshCalendars } = await import("@/server/domain/outbound/calendars");
  const { sweepOrders } = await import("@/server/domain/outbound/orders");
  await sweepOrders(now);
  await startTimed(now);
  // After unpaid places are let go and before messages, so an open place is told right away.
  const { tellWaiting } = await import("@/server/domain/outbound/waitlist");
  await tellWaiting(now);
  // Workflows first: what they write now goes out in the same round.
  const runs = await processDueRuns(now);
  const messages = await processDueMessages(now);
  const posts = await processDuePosts(now);
  const reports = await processReportMail(now);
  // Last, because these wait for other people's servers.
  const { syncDue } = await import("@/server/domain/outbound/subscriptions");
  await syncDue(now);
  const { sendAdResults } = await import("@/server/domain/outbound/ads");
  await sendAdResults(now);
  const { checkProspectDomains } = await import("@/server/domain/outbound/email-check");
  await checkProspectDomains();
  return { runs, messages, posts, reports, calendars: await refreshCalendars({ olderThan: 10 * 60_000 }, now) };
}

export async function heartbeat() {
  try {
    if (!(await rateLimit("heartbeat", 1, 60))) return null;
    return await runTimed();
  } catch (e) {
    console.error("heartbeat", e);
    return null;
  }
}

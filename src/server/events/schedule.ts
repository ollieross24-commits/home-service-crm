import "server-only";

/**
 * After a command commits events, process them soon after the response is sent.
 * Vercel Cron (/api/cron/events) is the safety net that picks up anything missed.
 */
export function scheduleEventProcessing() {
  if (process.env.EVENTS_INLINE === "off") return;
  void import("next/server")
    .then(({ after }) => {
      try {
        after(async () => {
          const { processEvents } = await import("./processor");
          await processEvents({ limit: 100 });
          // Texts that are due in the next few minutes (speed to lead) go out from here, so they don't wait for the daily cron.
          const { settleLeadResponses } = await import("@/server/domain/lead-response");
          await settleLeadResponses();
          const { heartbeat } = await import("./heartbeat");
          await heartbeat();
          // Somebody may be waiting for a website report right now. The heartbeat runs once a minute at most.
          const { openParkedSites } = await import("@/server/domain/outbound/workflows");
          const { deliverMessage } = await import("@/server/domain/outbound/messages");
          for (const id of (await openParkedSites()).sent) await deliverMessage(id);
        });
      } catch {
        // Not inside a request (tests, scripts): the cron endpoint or caller processes events.
      }
    })
    .catch(() => {});
}

import "server-only";
import { registerConsumer } from "@/server/events/registry";

/**
 * Once a customer's bill is paid in full they are given their set of referral cards (when the owner has turned that on).
 * Cards are only created, nothing is sent. A new consumer sees every old event, so only fresh payments count.
 */
registerConsumer({
  name: "referral_cards.auto_issue",
  types: ["payment.received"],
  handle: async (e) => {
    if (Date.now() - e.occurredAt.getTime() > 3 * 24 * 3600 * 1000) return "skipped";
    const p = e.payload as { invoiceId?: string; customerId?: string };
    if (!p.invoiceId || !p.customerId) return "skipped";
    const { systemDb, withSystemTenant } = await import("@/server/db/client");
    const { invoices, organizations } = await import("@/server/db/schema");
    const { eq } = await import("drizzle-orm");
    const { cardSettingsFor, issueCardsFor } = await import("./cards");
    const [org] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, e.organizationId));
    const cfg = cardSettingsFor(org?.settings);
    if (!cfg.enabled || !cfg.autoIssue) return "skipped";
    const [inv] = await systemDb().select({ status: invoices.status, customerId: invoices.customerId }).from(invoices).where(eq(invoices.id, p.invoiceId));
    if (!inv || inv.status !== "paid" || inv.customerId !== p.customerId) return "skipped";
    const made = await withSystemTenant({ organizationId: e.organizationId }, (tx) => issueCardsFor(tx, e.organizationId, p.customerId!, null));
    return made ? undefined : "skipped";
  },
});

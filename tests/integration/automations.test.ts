import { afterEach, describe, expect, it } from "vitest";
import { addDays, addHours } from "date-fns";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { automationRuns, invoices, messages, organizations } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob, scheduleJob, transitionJobStatus } from "@/server/domain/jobs";
import { createInvoiceFromJob, issueInvoice } from "@/server/domain/invoices";
import { recordPayment } from "@/server/domain/payments";
import { createLead } from "@/server/domain/leads";
import { saveNumber } from "@/server/domain/inbox";
import { listAutomations, updateAutomation } from "@/server/domain/automations";
import { runDueAutomations, scheduleTimeBased } from "@/server/automations/engine";
import { processEvents } from "@/server/events/processor";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { businessSlot, createOrgWithOwner } from "../support/factories";

const sent: { to: string; body: string }[] = [];
const fake: SmsProvider = {
  name: "quo",
  isConfigured: () => true,
  send: async (i) => {
    sent.push({ to: i.to, body: i.body });
    return { providerMessageId: `AC${Math.random().toString(36).slice(2)}`, status: "queued" };
  },
  parseWebhook: () => {
    throw new Error("unused");
  },
};
afterEach(() => setSmsProviderForTests(null));
const rnd = () => String(Math.floor(1000000 + Math.random() * 8999999));

async function setup() {
  const o = await createOrgWithOwner();
  await saveNumber.orThrow(o.actor, { phone: `902${rnd()}` });
  const phone = `902${rnd()}`;
  const cust = await createCustomer.orThrow(o.actor, { firstName: "Jane", lastName: "Auto", phone, address: { line1: "12 Elm St", city: "Charlottetown", province: "PE" } } as never);
  const autos = await listAutomations(o.actor);
  const id = (recipe: string) => autos.find((a) => a.recipe === recipe)!.id;
  const turnOn = (recipe: string, hours: number, smsTemplate?: string) => updateAutomation.orThrow(o.actor, { id: id(recipe), enabled: true, hours, channel: "sms", smsTemplate: smsTemplate ?? autos.find((a) => a.recipe === recipe)!.smsTemplate! });
  const runsFor = (recipe: string) => systemDb().select().from(automationRuns).where(eq(automationRuns.automationId, id(recipe)));
  return { ...o, cust, phone: `+1${phone}`, turnOn, runsFor, id };
}

describe("automations", () => {
  it("appointment reminder: planned once per start time, re-planned when the job moves, sent with the job details", async () => {
    setSmsProviderForTests(fake);
    const o = await setup();
    await o.turnOn("appointment_reminder", 24);
    const start = businessSlot(3);
    const j = await createJob.orThrow(o.actor, { customerId: o.cust.id, items: [{ name: "Windows", quantity: 1, unitPriceCents: 30000 }], startsAt: start.toISOString() } as never);
    const now = addHours(start, -30);
    expect(await scheduleTimeBased(o.actor.organizationId, now)).toBe(1);
    expect(await scheduleTimeBased(o.actor.organizationId, now)).toBe(0); // idempotent
    // nothing due yet
    expect((await runDueAutomations(now)).sent).toBe(0);

    // job moved a day later: the old reminder is skipped, a new one is planned
    const moved = addDays(start, 1);
    await scheduleJob.orThrow(o.actor, { id: j.id, startsAt: moved.toISOString(), override: true });
    await scheduleTimeBased(o.actor.organizationId, addHours(start, -23));
    const r1 = await runDueAutomations(addHours(start, -23));
    expect(r1.skipped).toBe(1);
    const runs = await o.runsFor("appointment_reminder");
    expect(runs.find((r) => r.status === "skipped")?.detail).toMatch(/moved/);
    const r2 = await runDueAutomations(addHours(moved, -23));
    expect(r2.sent).toBe(1);
    expect(sent.at(-1)).toMatchObject({ to: o.phone });
    expect(sent.at(-1)!.body).toMatch(/Hi Jane, a reminder that Test Washes is booked for .* at 12 Elm St, Charlottetown/);
  });

  it("review request: needs a review link, sends once, and not again to the same customer within 6 months", async () => {
    setSmsProviderForTests(fake);
    const o = await setup();
    await o.turnOn("review_request", 2);
    const complete = async () => {
      const j = await createJob.orThrow(o.actor, { customerId: o.cust.id, items: [{ name: "Gutters", quantity: 1, unitPriceCents: 20000 }], startsAt: businessSlot(3).toISOString() } as never);
      await transitionJobStatus.orThrow(o.actor, { id: j.id, to: "started" });
      await transitionJobStatus.orThrow(o.actor, { id: j.id, to: "completed" });
      await processEvents();
      return j;
    };
    await complete();
    const later = addHours(new Date(), 3);
    expect((await runDueAutomations(later)).skipped).toBe(1);
    expect((await o.runsFor("review_request"))[0].detail).toMatch(/No review link/);

    await systemDb().update(organizations).set({ settings: sql`settings || '{"googleReviewUrl":"https://g.page/r/test/review"}'::jsonb` }).where(eq(organizations.id, o.actor.organizationId));
    await complete();
    expect((await runDueAutomations(later)).sent).toBe(1);
    expect(sent.at(-1)!.body).toMatch(/g\.page\/r\/test\/review Reply STOP to opt out\.$/);
    await complete();
    expect((await runDueAutomations(later)).skipped).toBe(1);
    expect((await o.runsFor("review_request")).some((r) => /last 6 months/.test(r.detail ?? ""))).toBe(true);
  });

  it("overdue invoice reminder stops once the invoice is paid; turning an automation off cancels waiting runs", async () => {
    setSmsProviderForTests(fake);
    const o = await setup();
    await o.turnOn("invoice_overdue", 72);
    const mk = async () => {
      const j = await createJob.orThrow(o.actor, { customerId: o.cust.id, items: [{ name: "Siding", quantity: 1, unitPriceCents: 40000 }], startsAt: businessSlot(3).toISOString() } as never);
      await transitionJobStatus.orThrow(o.actor, { id: j.id, to: "started" });
      await transitionJobStatus.orThrow(o.actor, { id: j.id, to: "completed" });
      const inv = await createInvoiceFromJob.orThrow(o.actor, { jobId: j.id });
      await issueInvoice.orThrow(o.actor, { id: inv.id });
      const due = new Date(Date.now() - 4 * 86400_000).toISOString().slice(0, 10);
      await systemDb().update(invoices).set({ dueDate: due }).where(eq(invoices.id, inv.id));
      return inv;
    };
    const paid = await mk();
    const unpaid = await mk();
    expect(await scheduleTimeBased(o.actor.organizationId)).toBe(2);
    const [i] = await systemDb().select().from(invoices).where(eq(invoices.id, paid.id));
    await recordPayment.orThrow(o.actor, { invoiceId: paid.id, amount: (i.totalCents / 100).toFixed(2), method: "cash", receivedOn: new Date().toISOString().slice(0, 10) } as never);
    const r = await runDueAutomations();
    expect(r).toMatchObject({ sent: 1, skipped: 1 });
    expect(sent.at(-1)!.body).toMatch(/invoice #\d+ has \$\d+\.\d\d outstanding/);
    void unpaid;

    // a new waiting run is cancelled when the automation is switched off
    await mk();
    await scheduleTimeBased(o.actor.organizationId);
    await updateAutomation.orThrow(o.actor, { id: o.id("invoice_overdue"), enabled: false, hours: 72, channel: "sms" });
    expect((await o.runsFor("invoice_overdue")).filter((x) => x.status === "cancelled")).toHaveLength(1);
  });

  it("a text that can't be delivered is recorded as failed with the reason, never as sent", async () => {
    setSmsProviderForTests({ ...fake, isConfigured: () => false });
    const o = await setup();
    await o.turnOn("appointment_reminder", 24);
    const start = businessSlot(3);
    await createJob.orThrow(o.actor, { customerId: o.cust.id, items: [{ name: "Windows", quantity: 1, unitPriceCents: 30000 }], startsAt: start.toISOString() } as never);
    await scheduleTimeBased(o.actor.organizationId, addHours(start, -20));
    expect((await runDueAutomations(addHours(start, -20))).failed).toBe(1);
    const [run] = await o.runsFor("appointment_reminder");
    expect(run.status).toBe("failed");
    expect(run.detail).toMatch(/Quo isn't connected/);
    const outbound = await systemDb().select().from(messages).where(and(eq(messages.organizationId, o.actor.organizationId), eq(messages.category, "automation.appointment_reminder")));
    expect(outbound[0].status).toBe("not_sent");
  });

  it("new-lead auto-reply ignores leads typed in by staff", async () => {
    setSmsProviderForTests(fake);
    const o = await setup();
    await o.turnOn("new_lead_reply", 0);
    await createLead.orThrow(o.actor, { firstName: "Walk", lastName: "In", phone: "902 555 0123" } as never);
    await processEvents();
    expect(await o.runsFor("new_lead_reply")).toHaveLength(0);
  });
});

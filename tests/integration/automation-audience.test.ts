import { afterEach, describe, expect, it } from "vitest";
import { addHours } from "date-fns";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { automations } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob } from "@/server/domain/jobs";
import { listAutomations, setAutomationAudience, updateAutomation } from "@/server/domain/automations";
import { scheduleTimeBased } from "@/server/automations/engine";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { saveNumber } from "@/server/domain/inbox";
import { audienceWords, inAudience, normalizeAudience, tradeOfName } from "@/lib/automation-audience";
import { businessSlot, createOrgWithOwner } from "../support/factories";

const fake: SmsProvider = {
  name: "quo",
  isConfigured: () => true,
  send: async () => ({ providerMessageId: `AC${Math.random().toString(36).slice(2)}`, status: "queued" }),
  parseWebhook: () => {
    throw new Error("unused");
  },
};
afterEach(() => setSmsProviderForTests(null));
const rnd = () => String(Math.floor(1000000 + Math.random() * 8999999));

describe("automation audience (pure)", () => {
  it("maps names to trades and filters", () => {
    expect(tradeOfName("Snow removal")).toBe("snow_clearing");
    expect(tradeOfName("Christmas lights install")).toBe("holiday_lighting");
    expect(tradeOfName("Full detail")).toBe("car_detailing");
    const snowOnly = normalizeAudience({ trades: ["snow_clearing"], plan: "any" });
    expect(inAudience(snowOnly, { trades: ["snow_clearing"], isPlan: false }).ok).toBe(true);
    expect(inAudience(snowOnly, { trades: ["exterior_cleaning"], isPlan: false }).ok).toBe(false);
    expect(inAudience(snowOnly, { trades: [], isPlan: false }).ok).toBe(false);
    const plans = normalizeAudience({ trades: [], plan: "plan" });
    expect(inAudience(plans, { trades: [], isPlan: true }).ok).toBe(true);
    expect(inAudience(plans, { trades: [], isPlan: false }).ok).toBe(false);
    expect(audienceWords(normalizeAudience(null))).toBeTruthy();
  });
});

describe("automation audience (engine)", () => {
  it("stores and clears the audience, and only plans runs for jobs inside it", async () => {
    setSmsProviderForTests(fake);
    const o = await createOrgWithOwner();
    await saveNumber.orThrow(o.actor, { phone: `902${rnd()}` });
    const cust = await createCustomer.orThrow(o.actor, { firstName: "Sam", lastName: "Aud", phone: `902${rnd()}`, address: { line1: "1 Elm St", city: "Charlottetown", province: "PE" } } as never);
    const autos = await listAutomations(o.actor);
    const a = autos.find((x) => x.recipe === "appointment_reminder")!;
    await updateAutomation.orThrow(o.actor, { id: a.id, enabled: true, hours: 24, channel: "sms", smsTemplate: a.smsTemplate! });

    await setAutomationAudience.orThrow(o.actor, { id: a.id, trades: ["snow_clearing"], plan: "any" });
    const [row] = await systemDb().select().from(automations).where(eq(automations.id, a.id));
    expect(row.audience).toMatchObject({ trades: ["snow_clearing"], plan: "any" });

    const start = businessSlot(3);
    await createJob.orThrow(o.actor, { customerId: cust.id, items: [{ name: "Windows", quantity: 1, unitPriceCents: 30000 }], startsAt: start.toISOString() } as never);
    const now = addHours(start, -30);
    expect(await scheduleTimeBased(o.actor.organizationId, now)).toBe(0);

    await createJob.orThrow(o.actor, { customerId: cust.id, items: [{ name: "Snow removal", quantity: 1, unitPriceCents: 9000 }], startsAt: addHours(start, 2).toISOString() } as never);
    expect(await scheduleTimeBased(o.actor.organizationId, now)).toBe(1);

    await setAutomationAudience.orThrow(o.actor, { id: a.id, trades: [], plan: "any" });
    const [cleared] = await systemDb().select().from(automations).where(eq(automations.id, a.id));
    expect(cleared.audience).toBeNull();
  });

  it("refuses an audience on the new-lead reply", async () => {
    const o = await createOrgWithOwner();
    const lead = (await listAutomations(o.actor)).find((x) => x.recipe === "new_lead_reply")!;
    await expect(setAutomationAudience.orThrow(o.actor, { id: lead.id, trades: [], plan: "plan" })).rejects.toThrow();
  });
});

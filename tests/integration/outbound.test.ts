import { afterEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { organizations, outboundDeals, outboundProspects, platformStaff, tasks } from "@/server/db/schema";
import { setupOrganization } from "@/server/domain/organizations";
import { bringIn } from "../support/import";
import { addProspect, dialerQueue, logCall, outboundHome, setProspectDnc } from "@/server/domain/outbound";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { actorFor, createOrgWithOwner, createUser } from "../support/factories";

const sent: unknown[] = [];
const fake: SmsProvider = {
  name: "quo",
  isConfigured: () => true,
  send: async (i) => {
    sent.push(i);
    return { providerMessageId: "x", status: "queued" };
  },
  parseWebhook: () => {
    throw new Error("unused");
  },
};
afterEach(() => setSmsProviderForTests(null));

/** An outbound-agency business owned by a platform owner. */
async function agency() {
  const owner = await createUser("Agency Owner");
  await systemDb().insert(platformStaff).values({ userId: owner.id, role: "owner" });
  const { organizationId } = await setupOrganization(owner.id, { name: "Cold Calls Inc", province: "PE", timezone: "America/Halifax", industries: ["agency"] }, { additional: false });
  return { owner, organizationId, actor: await actorFor(owner.id, organizationId) };
}

describe("outbound agency", () => {
  it("only a platform owner can create the agency type, and it is exempt from billing", async () => {
    const nobody = await createUser("Regular Owner");
    await expect(setupOrganization(nobody.id, { name: "Sneaky", province: "PE", timezone: "America/Halifax", industries: ["agency"] })).rejects.toThrow(/isn't available/);
    const a = await agency();
    const [o] = await systemDb().select().from(organizations).where(eq(organizations.id, a.organizationId));
    expect(o.industries).toContain("agency");
    expect(o.billingStatus).toBe("exempt");
  });

  it("every command refuses an ordinary business", async () => {
    const o = await createOrgWithOwner();
    const r = await addProspect(o.actor, { company: "Nope", phone: "9025550101" } as never);
    expect(r.ok).toBe(false);
    await expect(dialerQueue(o.actor)).rejects.toThrow(/not found/i);
    await expect(outboundHome(o.actor)).rejects.toThrow(/not found/i);
  });

  it("a full dialer session: import, call, callback task, do-not-call, and no message is ever sent", async () => {
    setSmsProviderForTests(fake);
    const a = await agency();
    const csv = "Company,Contact,Phone,City,Province\nIsland HVAC,Dana Smith,902-555-0142,Charlottetown,PE\nMaple Roofing,Lee Wong,902-555-0143,Summerside,PE\nIsland HVAC again,Dana,(902) 555-0142,Charlottetown,PE\n,,9025550199,x,PE\n";
    const { counts } = await bringIn(a.actor, csv);
    expect(counts).toMatchObject({ rows: 4, added: 2, already: 1, unnamed: 1 });

    const queue = await dialerQueue(a.actor);
    expect(queue).toHaveLength(2);
    expect(queue[0].timezone).toBe("America/Halifax");
    expect(queue.every((q) => q.bucket === "fresh")).toBe(true);

    const [first, second] = queue;
    // a callback needs a future time and creates a to-do for the caller
    expect((await logCall(a.actor, { prospectId: first.id, outcome: "callback", callbackAt: new Date(Date.now() - 3600_000).toISOString() } as never)).ok).toBe(false);
    const at = new Date(Date.now() + 2 * 86400_000);
    await logCall.orThrow(a.actor, { prospectId: first.id, outcome: "callback", note: "Wants Thursday", callbackAt: at.toISOString() } as never);
    const todo = await systemDb().select().from(tasks).where(and(eq(tasks.organizationId, a.organizationId), eq(tasks.entityId, first.id)));
    expect(todo).toHaveLength(1);
    expect(todo[0].title).toMatch(/Call back Island HVAC/);
    expect(todo[0].dueAt?.getTime()).toBe(at.getTime());
    expect(todo[0].assigneeId).toBe(a.owner.id);

    // a later call replaces the old reminder
    await logCall.orThrow(a.actor, { prospectId: first.id, outcome: "meeting", monthly: "500", setupFee: "1500" } as never);
    const after = await systemDb().select().from(tasks).where(and(eq(tasks.organizationId, a.organizationId), eq(tasks.entityId, first.id)));
    expect(after.every((t) => t.completedAt)).toBe(true);
    const [p1] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, first.id));
    expect(p1).toMatchObject({ stage: "meeting", attempts: 2 });
    const [deal] = await systemDb().select().from(outboundDeals).where(eq(outboundDeals.prospectId, first.id));
    expect(deal).toMatchObject({ status: "open", monthlyCents: 50000, setupFeeCents: 150000 });

    // do not call blocks everything
    await logCall.orThrow(a.actor, { prospectId: second.id, outcome: "dnc" } as never);
    expect((await logCall(a.actor, { prospectId: second.id, outcome: "no_answer" } as never)).ok).toBe(false);
    await setProspectDnc.orThrow(a.actor, { id: second.id, dnc: true });
    expect(await dialerQueue(a.actor)).toHaveLength(0);

    const home = await outboundHome(a.actor);
    expect(home.today.dials).toBe(3);
    expect(home.today.meetings).toBe(1);
    expect(sent).toHaveLength(0);
  });

  it("a number can only be on the list once", async () => {
    const a = await agency();
    await addProspect.orThrow(a.actor, { company: "A", phone: "902-555-0150" } as never);
    const dup = await addProspect(a.actor, { company: "B", phone: "(902) 555 0150" } as never);
    expect(dup.ok).toBe(false);
  });
});

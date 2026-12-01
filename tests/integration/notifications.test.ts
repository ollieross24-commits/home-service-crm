import { describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { domainEvents, notifications, outboundEmails } from "@/server/db/schema";
import { createLead } from "@/server/domain/leads";
import { requestTimeOff, decideTimeOff } from "@/server/domain/people";
import { saveNotificationPreferences } from "@/server/domain/notifications";
import { processEvents } from "@/server/events/processor";
import { addMember, createOrgWithOwner } from "../support/factories";

const notesFor = (userId: string, type: string) => systemDb().select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, type)));

describe("notifications", () => {
  it("a new lead alerts the team (not the person who entered it); preferences turn alerts off or add an email copy", async () => {
    const o = await createOrgWithOwner();
    const sales = await addMember(o.actor, "sales", "Sally Rep");
    const office = await addMember(o.actor, "office", "Olive Office");
    await saveNotificationPreferences.orThrow(office.actor, { prefs: [{ type: "lead.created", inApp: false, email: false }] });
    await saveNotificationPreferences.orThrow(o.actor, { prefs: [{ type: "lead.created", inApp: true, email: true }] });

    await createLead.orThrow(sales.actor, { firstName: "Bob", lastName: "Lee", phone: "902 555 0177" } as never);
    await processEvents();
    expect(await notesFor(o.actor.userId!, "lead.created")).toHaveLength(1);
    expect(await notesFor(sales.user.id, "lead.created")).toHaveLength(0);
    expect(await notesFor(office.user.id, "lead.created")).toHaveLength(0);
    const mails = await systemDb().select().from(outboundEmails).where(and(eq(outboundEmails.organizationId, o.actor.organizationId), eq(outboundEmails.category, "notification.lead.created")));
    expect(mails).toHaveLength(1);
    expect(mails[0].status).toBe("not_sent"); // email isn't connected in tests: recorded, not claimed as sent

    await processEvents(); // processed once only
    expect(await notesFor(o.actor.userId!, "lead.created")).toHaveLength(1);
  });

  it("time off: managers hear about requests, the employee hears the decision", async () => {
    const o = await createOrgWithOwner();
    const tech = await addMember(o.actor, "technician", "Tim Tech");
    const req = await requestTimeOff.orThrow(tech.actor, { startsOn: "2027-03-01", endsOn: "2027-03-03", reason: "Trip" });
    await processEvents();
    const [n] = await notesFor(o.actor.userId!, "time_off.requested");
    expect(n.title).toBe("Tim Tech requested time off");
    await decideTimeOff.orThrow(o.actor, { id: req.id, approve: true });
    await processEvents();
    const [d] = await notesFor(tech.user.id, "time_off.decided");
    expect(d.title).toMatch(/was approved/);
  });

  it("events older than a day don't produce alerts", async () => {
    const o = await createOrgWithOwner();
    const sales = await addMember(o.actor, "sales", "Sam Rep");
    await createLead.orThrow(sales.actor, { firstName: "Old", lastName: "Lead", phone: "902 555 0188" } as never);
    await systemDb().update(domainEvents).set({ occurredAt: sql`now() - interval '2 days'` }).where(and(eq(domainEvents.organizationId, o.actor.organizationId), eq(domainEvents.type, "lead.created")));
    await processEvents();
    expect(await notesFor(o.actor.userId!, "lead.created")).toHaveLength(0);
  });

  it("rejects unknown notification types", async () => {
    const o = await createOrgWithOwner();
    const r = await saveNotificationPreferences(o.actor, { prefs: [{ type: "nope", inApp: true, email: true }] });
    expect(r.ok).toBe(false);
  });
});

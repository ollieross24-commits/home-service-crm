import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { memberships, organizations, outboundCalls, outboundReportMail } from "@/server/db/schema";
import { addProspect, myReportMail, outboundReport, processReportMail, reportEmail, sendReportNow, setReportMail } from "@/server/domain/outbound";
import { mailTimes } from "@/lib/outbound-reports";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; html: string; text: string }[] }));
vi.mock("resend", () => ({ Resend: class { emails = { send: async (m: (typeof mail.sent)[number]) => (mail.sent.push(m), { data: { id: `re_${Math.random()}` }, error: null }) }; } }));
beforeEach(() => { process.env.RESEND_API_KEY = "re_test"; mail.sent.length = 0; });
afterEach(() => { delete process.env.RESEND_API_KEY; });

const TZ = "America/Halifax";
const DAY = 86400_000;
async function call(actor: { organizationId: string; userId: string | null }, prospectId: string, at: Date, outcome = "meeting") {
  await systemDb().insert(outboundCalls).values({ organizationId: actor.organizationId, prospectId, userId: actor.userId, outcome, createdAt: at } as never);
}
const row = async (userId: string) => (await systemDb().select().from(outboundReportMail).where(eq(outboundReportMail.userId, userId)))[0];

describe("when it goes", () => {
  it("is Monday or the 1st at 8 where the business is, also when the clocks change", () => {
    const t = (every: "week" | "month", now: string) => { const { last, next } = mailTimes(every, TZ, new Date(now)); return [last.toISOString(), next.toISOString()]; };
    expect(t("week", "2026-12-24T12:00:00Z")).toEqual(["2026-12-21T12:00:00.000Z", "2026-12-28T12:00:00.000Z"]);
    expect(t("week", "2026-12-28T11:59:00Z")).toEqual(["2026-12-21T12:00:00.000Z", "2026-12-28T12:00:00.000Z"]);
    expect(t("week", "2026-12-28T12:00:00Z")).toEqual(["2026-12-28T12:00:00.000Z", "2027-01-04T12:00:00.000Z"]);
    // Late on Sunday there, already Monday in UTC.
    expect(t("week", "2026-12-28T02:00:00Z")[1]).toBe("2026-12-28T12:00:00.000Z");
    expect(t("week", "2027-03-10T12:00:00Z")).toEqual(["2027-03-08T12:00:00.000Z", "2027-03-15T11:00:00.000Z"]);
    expect(t("month", "2026-12-24T12:00:00Z")).toEqual(["2026-12-01T12:00:00.000Z", "2027-01-01T12:00:00.000Z"]);
  });
});

describe("the outbound report by email", () => {
  it("covers Monday to Sunday, goes once, and only to who asked", async () => {
    const a = await createAgency();
    const { actor: other } = await addMember(a.actor, "admin", "Olive Other");
    expect(await myReportMail(a.actor)).toBeNull();
    await setReportMail.orThrow(a.actor, { every: "week" });
    expect(await myReportMail(a.actor)).toBe("week");
    expect(await myReportMail(other)).toBeNull();
    const { nextAt: monday } = await row(a.owner.id);
    const { id } = await addProspect.orThrow(a.actor, { company: "Roofs Inc", source: "<b>Ads</b>" } as never);
    await call(a.actor, id, new Date(monday.getTime() - 9 * 3600_000)); // Sunday, 11 PM
    await call(other, id, new Date(monday.getTime() - 7 * DAY - 7 * 3600_000), "no_answer"); // Monday, 1 AM
    await call(a.actor, id, new Date(monday.getTime() - 3600_000), "no_answer"); // this Monday, 7 AM
    await call(a.actor, id, new Date(monday.getTime() - 8 * DAY), "no_answer"); // the week before
    expect(await processReportMail(new Date(monday.getTime() - 60_000))).toMatchObject({ sent: 0 });
    expect(mail.sent).toHaveLength(0);
    await Promise.all([processReportMail(monday), processReportMail(monday)]);
    await processReportMail(new Date(monday.getTime() + 60_000));
    const mine = mail.sent.filter((m) => m.to === a.actor.userEmail);
    expect(mine).toHaveLength(1);
    expect(mail.sent.some((m) => m.to === other.userEmail)).toBe(false);
    expect(mine[0].subject).toMatch(/: 2 calls, 1 meeting, 0 won$/);
    expect(mine[0].text).toContain("Calls made: 2. 1 before (+100%).");
    expect(mine[0].text).toContain("/outbound/reports?days=7");
    expect(mine[0].html).not.toContain("<b>Ads</b>");
    expect((await row(a.owner.id)).nextAt.getTime()).toBeGreaterThan(monday.getTime() + 6 * DAY);
  });

  it("sends one report after a long silence, about the last full week", async () => {
    const a = await createAgency();
    await setReportMail.orThrow(a.actor, { every: "week" });
    const { nextAt } = await row(a.owner.id);
    const now = new Date(nextAt.getTime() + 24 * DAY);
    const { id } = await addProspect.orThrow(a.actor, { company: "Roofs Inc" } as never);
    await call(a.actor, id, new Date(nextAt.getTime() + 20 * DAY), "no_answer");
    await processReportMail(now);
    await processReportMail(now);
    expect(mail.sent.filter((m) => m.to === a.actor.userEmail).map((m) => m.subject)).toEqual([expect.stringMatching(/: 1 call, 0 meetings, 0 won$/)]);
  });

  it("skips an empty week, stops for people who left, and can be turned off", async () => {
    const a = await createAgency();
    await setReportMail.orThrow(a.actor, { every: "month" });
    await expect(sendReportNow(a.actor)).rejects.toThrow(/nothing to send/);
    const { nextAt } = await row(a.owner.id);
    await processReportMail(nextAt);
    expect(mail.sent).toHaveLength(0);
    const { actor: left } = await addMember(a.actor, "admin", "Lee Left");
    await setReportMail.orThrow(left, { every: "week" });
    await systemDb().update(memberships).set({ status: "deactivated" }).where(eq(memberships.userId, left.userId!));
    await processReportMail(new Date((await row(left.userId!)).nextAt));
    expect(await row(left.userId!)).toBeUndefined();
    await setReportMail.orThrow(a.actor, { every: null });
    expect(await myReportMail(a.actor)).toBeNull();
  });

  it("shows people only what the report page shows them", async () => {
    const a = await createAgency();
    const { actor: rep } = await addMember(a.actor, "sales", "Sam Sales");
    const { id } = await addProspect.orThrow(a.actor, { company: "Roofs Inc" } as never);
    await call(a.actor, id, new Date());
    await call(rep, id, new Date(), "no_answer");
    await sendReportNow(rep);
    expect(mail.sent[0]).toMatchObject({ to: rep.userEmail, subject: expect.stringMatching(/^Your outbound, .*: 1 call, 0 meetings, 0 won$/) });
    await systemDb().update(organizations).set({ billingStatus: "active" }).where(eq(organizations.id, a.organizationId));
    await expect(sendReportNow(rep)).rejects.toThrow();
    const { actor: shop } = await createOrgWithOwner();
    expect((await setReportMail(shop, { every: "week" })).ok).toBe(false);
  });

  it("writes names people typed as plain words", async () => {
    const a = await createAgency();
    const r = await outboundReport(a.actor, 7, null);
    const m = reportEmail({ ...r, now: { ...r.now, calls: 1 }, sources: [{ name: '<img src=x onerror="alert(1)">', prospects: 1, meetings: 1, won: 0, monthly: 0 }] }, { every: "week", orgName: "A & B", currency: "CAD", everyone: true })!;
    expect(m.html).not.toContain("<img");
    expect(m.html).toContain("&lt;img");
  });
});

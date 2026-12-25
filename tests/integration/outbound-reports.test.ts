import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { outboundBookings, outboundCalls, outboundDeals, outboundPageDays, outboundPages, outboundProspects, outboundSubmissions } from "@/server/db/schema";
import { addProspect, createDeal, logCall, moveDeal, outboundReport } from "@/server/domain/outbound";
import { DEFAULT_STYLE, startForm } from "@/lib/landing-pages";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const rnd = () => Math.random().toString(36).slice(2, 8);

describe("outbound reports", () => {
  it("counts calls, meetings, steps, sources and wins, against the time before", async () => {
    const a = await createAgency(`Reports ${rnd()}`);
    const org = a.organizationId;
    const { actor: mate } = await addMember(a.actor, "admin", "Mate");
    const add = async (company: string, source: string) => (await addProspect.orThrow(a.actor, { company, source, phone: `902${Math.floor(2_000_000 + Math.random() * 7_999_999)}` })).id;
    const [one, two, three] = [await add("One", "Referral"), await add("Two", "Referral"), await add("Three", "")];
    await logCall.orThrow(a.actor, { prospectId: one, outcome: "meeting" });
    await logCall.orThrow(mate, { prospectId: two, outcome: "no_answer" });
    // The same meeting, put in the calendar on the same day, is still one.
    await systemDb().insert(outboundBookings).values([{ organizationId: org, prospectId: one, hostId: a.owner.id, title: "M", startsAt: ago(0.01), endsAt: new Date(), status: "done" }, { organizationId: org, hostId: a.owner.id, title: "Busy", startsAt: ago(0.01), endsAt: new Date(), status: "blocked" }]);
    await systemDb().insert(outboundCalls).values([{ organizationId: org, prospectId: two, userId: a.owner.id, outcome: "voicemail", createdAt: ago(10) }, { organizationId: org, prospectId: two, userId: a.owner.id, outcome: "voicemail", createdAt: ago(40) }]);
    const { id: dealId } = await createDeal.orThrow(a.actor, { prospectId: three, setupFee: "500", monthly: "300", name: "", pipelineId: "", stageId: "", expectedClose: "", ownerId: mate.userId });
    await moveDeal.orThrow(a.actor, { id: dealId, status: "won" });

    const r = await outboundReport(a.actor, 30, null);
    expect(r.now).toMatchObject({ calls: 3, reached: 1, meetings: 1, added: 3, won: 1, monthly: 30_000, setup: 50_000 });
    expect(r.before.calls).toBe(1);
    expect(r.buckets).toHaveLength(30);
    expect(r.buckets.reduce((n, b) => n + b.calls, 0)).toBe(3);
    // Three was won without a call, which still counts for every step before.
    expect(r.steps).toEqual([3, 3, 2, 2, 1, 1]);
    expect(r.sources).toEqual([{ name: "Added by hand", prospects: 1, meetings: 1, won: 1, monthly: 30_000 }, { name: "Referral", prospects: 2, meetings: 1, won: 0, monthly: 0 }]);
    expect(r.team.map((t) => [t.name, t.calls, t.meetings, t.won])).toEqual([["Mate", 1, 0, 1], ["Agency Owner", 2, 1, 0]]);
    expect(r.meetings).toEqual({ showed: 1, missed: 0, canceled: 0, ahead: 0 });
    expect(r.daysToWin).toBe(0);
    const m = await outboundReport(a.actor, 7, mate.userId);
    expect(m.now).toMatchObject({ calls: 1, meetings: 0, won: 1 });
    expect(m.team).toHaveLength(1);
    expect((await outboundReport(a.actor, 365, "' or 1=1")).now.calls).toBe(4);
  });

  it("follows an ad to the client it brought", async () => {
    const a = await createAgency(`Ads ${rnd()}`);
    const org = a.organizationId;
    const { id } = await addProspect.orThrow(a.actor, { company: "Ad Co", source: "Page: Review" });
    const [pg] = await systemDb().insert(outboundPages).values({ organizationId: org, name: "Review", slug: `rep-${rnd()}`, form: startForm("A"), style: DEFAULT_STYLE }).returning({ id: outboundPages.id });
    const from = { source: "facebook", campaign: "december" };
    await systemDb().insert(outboundSubmissions).values([{ organizationId: org, pageId: pg.id, prospectId: id, answers: [], from, isNew: true }, { organizationId: org, pageId: pg.id, prospectId: id, answers: [], from, isNew: false }]);
    await systemDb().insert(outboundPageDays).values({ organizationId: org, pageId: pg.id, day: new Date().toISOString().slice(0, 10), views: 8 });
    const { id: dealId } = await createDeal.orThrow(a.actor, { prospectId: id, setupFee: "0", monthly: "100", name: "", pipelineId: "", stageId: "", expectedClose: "", ownerId: "" });
    await moveDeal.orThrow(a.actor, { id: dealId, status: "lost", lostReason: "Too pricey" });
    let r = await outboundReport(a.actor, 30, null);
    expect(r.lost).toEqual([{ reason: "Too pricey", n: 1 }]);
    expect(r.pages).toEqual([{ id: pg.id, name: "Review", views: 8, answers: 2 }]);
    await systemDb().update(outboundDeals).set({ status: "won" }).where(eq(outboundDeals.id, dealId));
    r = await outboundReport(a.actor, 30, null);
    expect(r.ads).toMatchObject([{ source: "facebook", campaign: "december", people: 1, won: 1, monthly: 10_000 }]);
  });

  it("is empty for a new agency and closed to everyone else", async () => {
    const a = await createAgency(`Empty ${rnd()}`);
    const r = await outboundReport(a.actor, 90, null);
    expect(r.steps).toEqual([0, 0, 0, 0, 0, 0]);
    expect(r.daysToWin).toBeNull();
    const shop = await createOrgWithOwner();
    await expect(outboundReport(shop.actor, 30, null)).rejects.toThrow(/not found/i);
    expect(await systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, a.organizationId))).toEqual([]);
  });
});

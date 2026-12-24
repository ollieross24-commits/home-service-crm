import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { customers, notifications, organizations, reviewRequests, tasks } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { saveNumber } from "@/server/domain/inbox";
import { askForReview, getRating, googleLinkFor, leaveNote, leaveWords, markHandled, publicWall, rate, rateFromLink, reviewLinkForJob, reviewOverview, saveReviewSettings, saveWall, showWords, takeBackWords, wordsName } from "@/server/domain/reviews";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { cleanQuote, shortName, summarize } from "@/lib/reviews";
import { addMember, createOrgWithOwner } from "../support/factories";

let sent: string[] = [];
const fake: SmsProvider = { name: "quo", isConfigured: () => true, send: async (i) => (sent.push(i.body), { providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) };
beforeEach(() => {
  sent = [];
  setSmsProviderForTests(fake);
});
afterEach(() => setSmsProviderForTests(null));
const phone = () => `902${Math.floor(2000000 + Math.random() * 7999999)}`;

async function setup() {
  const o = await createOrgWithOwner("Rated Co");
  await saveNumber.orThrow(o.actor, { phone: phone() });
  await saveReviewSettings.orThrow(o.actor, { googleReviewUrl: "https://g.page/r/test/review", starsFirst: true });
  const c = await createCustomer.orThrow(o.actor, { firstName: "Jane", lastName: "Smith", phone: phone(), smsOptIn: true });
  const ask = async () => {
    await askForReview(o.actor, { customerId: c.id, channel: "sms", again: true });
    return sent.at(-1)!.match(/\/rate\/([A-Za-z0-9_-]+)/)![1];
  };
  return { ...o, customerId: c.id, ask };
}
const notes = (orgId: string) => systemDb().select().from(notifications).where(and(eq(notifications.organizationId, orgId), eq(notifications.type, "review.low")));
const todos = (orgId: string) => systemDb().select().from(tasks).where(eq(tasks.organizationId, orgId));

describe("review requests", () => {
  it("5 stars: no alert, and going to Google is counted", async () => {
    const o = await setup();
    const token = await o.ask();
    expect(sent.at(-1)).toMatch(/Hi Jane, thanks for choosing Rated Co! .* Reply STOP to opt out\.$/);
    await rate(token, 5);
    expect(await notes(o.organizationId)).toHaveLength(0);
    expect(await googleLinkFor(token)).toBe("https://g.page/r/test/review");
    const v = await reviewOverview(o.actor);
    expect(v.summary).toMatchObject({ total: 1, average: 5, goodShare: 1 });
    expect(v.sent).toMatchObject({ asked: 1, answered: 1, google: 1, open: 0 });
  });

  it("below 4: alerts once, keeps a to-do with their words, and the rating locks after the note", async () => {
    const o = await setup();
    const token = await o.ask();
    await rate(token, 2);
    await rate(token, 3);
    expect(await notes(o.organizationId)).toHaveLength(1);
    await leaveNote(token, { comment: "Missed two windows", wantsContact: true });
    await leaveNote(token, { comment: "A second try is ignored" });
    await rate(token, 5);
    const r = (await getRating(token))!.r;
    expect(r).toMatchObject({ rating: 3, comment: "Missed two windows", wantsContact: true });
    const [t] = await todos(o.organizationId);
    expect(t.title).toBe("Make it right with Jane Smith");
    expect(t.description).toMatch(/Missed two windows/);
    expect((await reviewOverview(o.actor, { show: "low" })).sent.open).toBe(1);
    await markHandled.orThrow(o.actor, { id: r.id, handled: true });
    expect((await todos(o.organizationId))[0].completedAt).not.toBeNull();
    expect((await reviewOverview(o.actor)).sent.open).toBe(0);
  });

  it("asks a person once in 6 months unless told to, and never after they opt out", async () => {
    const o = await setup();
    await askForReview(o.actor, { customerId: o.customerId, channel: "sms" });
    await expect(askForReview(o.actor, { customerId: o.customerId, channel: "sms" })).rejects.toThrow(/already asked/);
    await systemDb().update(customers).set({ smsOptIn: false }).where(eq(customers.id, o.customerId));
    await expect(askForReview(o.actor, { customerId: o.customerId, channel: "sms", again: true })).rejects.toThrow(/opted out/);
    expect(sent).toHaveLength(1);
  });

  it("a request that can't be delivered isn't kept", async () => {
    const o = await setup();
    setSmsProviderForTests({ ...fake, send: async () => { throw new Error("down"); } });
    await expect(askForReview(o.actor, { customerId: o.customerId, channel: "sms" })).rejects.toThrow();
    expect(await systemDb().select().from(reviewRequests).where(eq(reviewRequests.organizationId, o.organizationId))).toHaveLength(0);
  });

  it("the shared link makes its own rating, checks its input and is limited per visitor", async () => {
    const o = await setup();
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, o.organizationId));
    const { token } = await rateFromLink(org.slug, 1, { ip: "10.1.1.1" });
    await leaveNote(token, { comment: "No show", wantsContact: true, name: "Pat", contact: "902-555-0100" });
    expect((await reviewOverview(o.actor)).rows[0].r).toMatchObject({ source: "link", name: "Pat", contact: "902-555-0100", rating: 1 });
    await expect(rateFromLink(org.slug, 9, { ip: "10.1.1.2" })).rejects.toThrow();
    await expect(rateFromLink("no-such-business", 5)).rejects.toThrow(/not found/i);
    for (let i = 0; i < 7; i++) await rateFromLink(org.slug, 5, { ip: "10.1.1.1" });
    await expect(rateFromLink(org.slug, 5, { ip: "10.1.1.1" })).rejects.toThrow(/Too many/);
  });

  it("belongs to one business, and a bad token finds nothing", async () => {
    const a = await setup();
    const b = await setup();
    const token = await a.ask();
    const id = (await getRating(token))!.r.id;
    expect((await reviewOverview(b.actor, { show: "waiting" })).rows).toHaveLength(0);
    expect((await markHandled(b.actor, { id, handled: true })).ok).toBe(false);
    expect(await getRating("' or 1=1 --")).toBeNull();
    await expect(askForReview(b.actor, { customerId: a.customerId, channel: "sms" })).rejects.toThrow(/not found/i);
  });

  it("one link per job", async () => {
    const o = await setup();
    const { createJob } = await import("@/server/domain/jobs");
    const j = await createJob.orThrow(o.actor, { customerId: o.customerId, title: "Windows", items: [{ name: "Windows", quantity: 1, unitPriceCents: 10000 }] } as never);
    const one = await reviewLinkForJob(o.organizationId, j.id, o.customerId);
    expect((await reviewLinkForJob(o.organizationId, j.id, o.customerId)).url).toBe(one.url);
  });
});

it("summarizes ratings", () => {
  expect(summarize([])).toMatchObject({ total: 0, average: null });
  expect(summarize([{ rating: 5, count: 3 }, { rating: 2, count: 1 }])).toMatchObject({ total: 4, average: 4.3, goodShare: 0.75 });
});

describe("reviews on the business's website", () => {
  async function wall() {
    const o = await setup();
    await saveWall.orThrow(o.actor, { on: true, dark: false });
    const slug = (await systemDb().select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, o.organizationId)))[0].slug;
    const row = async (token: string) => (await getRating(token))!.r;
    const pick = async (token: string, show = true) => {
      const r = await row(token);
      return showWords.orThrow(o.actor, { id: r.id, show, quoteAt: (r.quoteAt ?? new Date()).toISOString() });
    };
    return { ...o, slug, row, pick };
  }

  it("shows only what the customer agreed to and the business picked, next to the average of every rating", async () => {
    const o = await wall();
    const [a, b, c] = [await o.ask(), await o.ask(), await o.ask()];
    await rate(a, 5);
    await rate(b, 4);
    await rate(c, 1);
    await leaveNote(c, { comment: "Never showed up" });
    expect(wordsName((await getRating(a))!)).toBe("Jane S.");
    await leaveWords(a, { quote: "On time,  and  spotless.", name: "Jane S." });
    await leaveWords(b, { quote: "Good value", name: "J. Smith" });
    expect((await publicWall(o.slug))!.rows).toEqual([]);
    expect((await reviewOverview(o.actor, { show: "words" })).sent.words).toBe(2);
    await o.pick(a);
    const w = (await publicWall(o.slug))!;
    expect(w.rows.map((r) => [r.quote, r.name, r.rating])).toEqual([["On time, and spotless.", "Jane S.", 5]]);
    expect(w).toMatchObject({ average: 3.3, total: 3 });
    expect(JSON.stringify(w)).not.toContain("Never showed up");
    await o.pick(a, false);
    expect((await publicWall(o.slug))!.rows).toEqual([]);
  });

  it("can be taken back, and new words or other stars have to be picked again", async () => {
    const o = await wall();
    const t = await o.ask();
    await rate(t, 5);
    await leaveWords(t, { quote: "Lovely people", name: "Jane" });
    const seen = await o.row(t);
    await expect(leaveWords(t, { quote: "Something else", name: "Jane" })).rejects.toThrow(/already sent/);
    await o.pick(t);
    await rate(t, 5);
    expect((await publicWall(o.slug))!.rows).toHaveLength(1);
    await rate(t, 4);
    expect((await publicWall(o.slug))!.rows).toHaveLength(0);
    await o.pick(t);
    await takeBackWords(t);
    expect((await publicWall(o.slug))!.rows).toHaveLength(0);
    await leaveWords(t, { quote: "Buy cheap pills here", name: "Jane" });
    expect((await publicWall(o.slug))!.rows).toHaveLength(0);
    // The business had the old words on its screen.
    await expect(showWords.orThrow(o.actor, { id: seen.id, show: true, quoteAt: seen.quoteAt!.toISOString() })).rejects.toThrow(/changed or took back/);
    // One alert a day, however often they write it again.
    expect(await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, o.organizationId), eq(notifications.type, "review.words")))).toHaveLength(1);
  });

  it("is off until switched on, and needs a good rating and real words", async () => {
    const o = await setup();
    const t = await o.ask();
    await rate(t, 5);
    const [{ slug }] = await systemDb().select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, o.organizationId));
    await expect(leaveWords(t, { quote: "Great work", name: "Jane" })).rejects.toThrow(/not found/i);
    expect(await publicWall(slug)).toBeNull();
    await saveWall.orThrow(o.actor, { on: true, dark: true });
    await saveReviewSettings.orThrow(o.actor, { googleReviewUrl: "", starsFirst: false });
    expect(await publicWall(slug)).toMatchObject({ dark: true });
    for (const bad of [{ quote: " \u200b ", name: "Jane" }, { quote: "x".repeat(601), name: "Jane" }, { quote: "Great work", name: "https://evil.test" }]) await expect(leaveWords(t, bad)).rejects.toThrow(/check what you wrote/);
    const low = await o.ask();
    await expect(leaveWords(low, { quote: "Great work", name: "Jane" })).rejects.toThrow(/Pick a star/);
    await rate(low, 2);
    await expect(leaveWords(low, { quote: "Great work", name: "Jane" })).rejects.toThrow(/Pick a star/);
    await leaveWords(t, { quote: "Great work", name: "Jane" });
    // Switched off or closed, nothing shows, and taking it back still works.
    await saveWall.orThrow(o.actor, { on: false, dark: false });
    expect(await publicWall(slug)).toBeNull();
    await takeBackWords(t);
    expect((await getRating(t))!.r.quote).toBeNull();
    await saveWall.orThrow(o.actor, { on: true, dark: false });
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, o.organizationId));
    expect(await publicWall(slug)).toBeNull();
    for (const x of ["", "nope", null, { a: 1 }, "x".repeat(200)]) expect(await publicWall(x)).toBeNull();
  });

  it("nobody else can put words on or off a business's website", async () => {
    const o = await wall();
    const t = await o.ask();
    await rate(t, 5);
    await leaveWords(t, { quote: "Great work", name: "Jane" });
    const r = await o.row(t);
    const other = await createOrgWithOwner("Other Co");
    for (const show of [true, false]) await expect(showWords.orThrow(other.actor, { id: r.id, show, quoteAt: r.quoteAt!.toISOString() })).rejects.toThrow(/not found/i);
    const { actor: tech } = await addMember(o.actor, "technician", "Tim Tech");
    await expect(showWords.orThrow(tech, { id: r.id, show: true, quoteAt: r.quoteAt!.toISOString() })).rejects.toThrow();
    await expect(saveWall.orThrow(tech, { on: false, dark: false })).rejects.toThrow();
    expect((await reviewOverview(other.actor, { show: "words" })).rows).toHaveLength(0);
  });

  it("tidies spaces and hidden characters but keeps the words", () => {
    expect(cleanQuote("  Très bien!\r\n\r\n\r\n\u202eMerci 👍  ")).toBe("Très bien!\n\nMerci 👍");
    expect([shortName("Dana", "smith"), shortName("Dana", ""), shortName(null, "Smith"), shortName("", null)]).toEqual(["Dana", "Dana", "", ""].map((x, i) => (i ? x : "Dana S.")));
  });
});

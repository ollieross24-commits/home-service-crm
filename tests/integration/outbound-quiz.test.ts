import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { outboundActivity, outboundProspects, outboundSubmissions } from "@/server/db/schema";
import { addProspect, pageDetail, pageNumbers, publicPage, saveBookingType, saveField, savePage, saveSaved, setPageLive, submitPage } from "@/server/domain/outbound";
import { DEFAULT_STYLE, newField, newResult, startForm, type PageForm } from "@/lib/landing-pages";
import { OFFICE_HOURS } from "@/lib/booking-slots";
import type { Actor } from "@/server/domain/_core/actor";
import { createAgency } from "../support/agency";

const rnd = () => Math.random().toString(36).slice(2, 8);
const quiz = (o: Partial<PageForm> = {}): PageForm =>
  startForm("Acme", {
    fields: [{ ...newField("choice", "size1"), label: "How many vans?", options: ["One", "Five", "Ten"], points: [0, 10, 30], required: true }, newField("email", "mail1")],
    after: "result",
    results: [newResult("low1", { title: "Just starting", body: "Start small.", tag: "Quiz low" }), newResult("mid1", { from: 10, title: "Growing", body: "{{saved.offer}}", tag: "Quiz mid" }), newResult("top1", { from: 30, title: "Big", tag: "Quiz, top", to: "url", url: "https://acme.test/big", button: "See the big plan" })],
    ...o,
  });
const intro = (actor: Actor) => ({ name: "Intro", description: "", minutes: 15, stepMinutes: 15, how: "phone", place: "", hostIds: [actor.userId!], hours: OFFICE_HOURS, bufferMinutes: 0, noticeHours: 1, horizonDays: 30, dailyMax: null, questions: [], reminders: [], active: true }) as never;

async function setup() {
  const a = await createAgency(`Quiz ${rnd()}`);
  await saveSaved.orThrow(a.actor, { name: "Offer", value: "Half off in March" });
  const input = (form: PageForm) => ({ kind: "form" as const, name: "Fit quiz", blocks: [], form, style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "Quiz", listId: "", ownerId: "" });
  const page = async (form = quiz()) => {
    const p = await savePage.orThrow(a.actor, input(form));
    await setPageLive.orThrow(a.actor, { id: p.id, live: true });
    return p;
  };
  const by = async (email: string) => (await systemDb().select().from(outboundProspects).where(and(eq(outboundProspects.email, email), eq(outboundProspects.organizationId, a.organizationId))))[0];
  return { ...a, page, input, by };
}

describe("a quiz", () => {
  it("shows the result for the points, and keeps everything else to itself", async () => {
    const s = await setup();
    const p = await s.page();
    const seen = JSON.stringify(await publicPage(p.slug));
    expect(seen).not.toMatch(/Just starting|Growing|Quiz low|acme\.test|"points"|results/);
    const email = `q${rnd()}@x.test`;
    expect(await submitPage(p.slug, { answers: { size1: "Five", mail1: email } })).toEqual({ result: { title: "Growing", body: "Half off in March", points: null, button: null } });
    expect(await submitPage(p.slug, { answers: { size1: "Ten", mail1: `b${rnd()}@x.test` } })).toEqual({ result: { title: "Big", body: "", points: null, button: { label: "See the big plan", go: "https://acme.test/big" } } });
    const row = await s.by(email);
    const notes = await systemDb().select({ detail: outboundActivity.detail }).from(outboundActivity).where(and(eq(outboundActivity.prospectId, row.id), eq(outboundActivity.kind, "form")));
    expect(notes[0].detail).toMatch(/Points: 10\nResult: Growing$/);
    expect((await pageDetail(s.actor, p.id)).people.map((x) => x.result)).toEqual(["Big", "Growing"]);
    expect((await pageNumbers(s.actor, p.id, 30)).results).toEqual([{ name: "Big", n: 1 }, { name: "Growing", n: 1 }]);
  });

  it("swaps the tag and the saved result when somebody does it again, and leaves the team's own words alone", async () => {
    const s = await setup();
    await saveField.orThrow(s.actor, { label: "Quiz result", type: "text" });
    const key = "quiz_result";
    const p = await s.page(quiz({ resultTo: key, showPoints: true }));
    const email = `r${rnd()}@x.test`;
    expect(await submitPage(p.slug, { answers: { size1: "One", mail1: email } })).toMatchObject({ result: { points: { got: 0, most: 30 } } });
    expect(await s.by(email)).toMatchObject({ tags: ["Quiz", "Quiz low"], score: 0, custom: { [key]: "Just starting" } });
    await submitPage(p.slug, { answers: { size1: "Ten", mail1: email } });
    expect(await s.by(email)).toMatchObject({ tags: ["Quiz", "Quiz top"], score: 30, custom: { [key]: "Big" } });
    const row = await s.by(email);
    await systemDb().update(outboundProspects).set({ custom: { [key]: "Ask Dana first" }, tags: ["VIP", "Quiz top"] }).where(eq(outboundProspects.id, row.id));
    await submitPage(p.slug, { answers: { size1: "Five", mail1: email } });
    expect(await s.by(email)).toMatchObject({ tags: ["VIP", "Quiz", "Quiz mid"], custom: { [key]: "Ask Dana first" } });
  });

  it("opens a booking page known only to somebody new, and drops a button that goes nowhere", async () => {
    const s = await setup();
    const known = `k${rnd()}@x.test`;
    await addProspect.orThrow(s.actor, { company: "Known Co", email: known } as never);
    const b = await saveBookingType.orThrow(s.actor, intro(s.actor));
    const next = await savePage.orThrow(s.actor, { ...s.input(startForm("Acme")), name: "Next", kind: "form" });
    const p = await s.page(quiz({ results: [newResult("low1", { title: "Low", to: "page", toId: next.id, button: "Read on" }), newResult("mid1", { from: 10, title: "Mid", to: "book", toId: b.id, button: "Pick a time" })] }));
    const button = async (size1: string, mail1: string) => ((await submitPage(p.slug, { answers: { size1, mail1 } })) as { result: { button: { go: string } | null } }).result.button;
    expect((await button("Five", `n${rnd()}@x.test`))!.go).toMatch(/^\/b\/[^?]+\?p=.+/);
    expect((await button("Five", known))!.go).toMatch(/^\/b\/[^?]+$/);
    // The next page isn't live yet.
    expect(await button("One", `m${rnd()}@x.test`)).toBeNull();
    await setPageLive.orThrow(s.actor, { id: next.id, live: true });
    expect((await button("One", `o${rnd()}@x.test`))!.go).toBe(`/l/${next.slug}`);
  });

  it("can't point at another business's pages", async () => {
    const [s, other] = [await setup(), await setup()];
    const theirs = await other.page();
    const b = await saveBookingType.orThrow(other.actor, intro(other.actor));
    const to = (o: object) => quiz({ results: [newResult("low1", { title: "Low" }), newResult("mid1", { from: 10, title: "Mid", button: "Go", ...o })] });
    await expect(savePage.orThrow(s.actor, s.input(to({ to: "page", toId: theirs.id })))).rejects.toThrow(/not found/i);
    await expect(savePage.orThrow(s.actor, s.input(to({ to: "book", toId: b.id })))).rejects.toThrow(/not found/i);
    await expect(savePage.orThrow(s.actor, s.input(to({ to: "url", url: "http://plain.test" })))).rejects.toThrow();
  });

  it("changes nothing for a form that only says thanks", async () => {
    const s = await setup();
    const p = await s.page(quiz({ after: "thanks" }));
    expect(await submitPage(p.slug, { answers: { size1: "Ten", mail1: `t${rnd()}@x.test` } })).toHaveProperty("thanks");
    const [row] = await systemDb().select().from(outboundSubmissions).where(eq(outboundSubmissions.pageId, p.id));
    expect(row).toMatchObject({ points: 30, result: null });
  });
});

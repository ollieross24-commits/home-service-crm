import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { outboundPageTests, outboundPages, outboundProspects, outboundSubmissions } from "@/server/db/schema";
import { countView, deletePage, endTest, listPages, makeVersion, pageDetail, publicPage, savePage, setPageLive, sideFor, startTest, submitPage } from "@/server/domain/outbound";
import { DEFAULT_STYLE, newBlock, newField, startForm, type Block } from "@/lib/landing-pages";
import { verdict } from "@/lib/split-test";
import { createAgency } from "../support/agency";

const rnd = () => Math.random().toString(36).slice(2, 8);
type Agency = Awaited<ReturnType<typeof createAgency>>;
const save = (a: Agency, heading: string, more: Partial<Parameters<typeof savePage.orThrow>[1]> = {}) =>
  savePage.orThrow(a.actor, { kind: "page", name: "Free review", blocks: [{ ...newBlock("hero", "hero1"), heading, side: "form" } as Block], form: startForm("Acme", { fields: [newField("name", "name1"), newField("email", "mail1")] }), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "from a", listId: "", ownerId: "", ...more });
const heading = (p: Awaited<ReturnType<typeof publicPage>>) => (p!.blocks[0] as { heading: string }).heading;

async function running() {
  const a = await createAgency(`Split ${rnd()}`);
  const page = await save(a, "Version A");
  await setPageLive.orThrow(a.actor, { id: page.id, live: true });
  const b = await makeVersion.orThrow(a.actor, { id: page.id });
  await save(a, "Version B", { id: b.id, name: "B", slug: `b-${rnd()}`, tag: "" });
  await startTest.orThrow(a.actor, { pageId: page.id });
  const { test } = await pageDetail(a.actor, page.id);
  // Two visitors who land on different sides.
  const who = (side: "a" | "b") => Array.from({ length: 200 }, (_, i) => `10.0.0.${i}|Browser`).find((v) => sideFor(test!.id, v) === side)!;
  return { ...a, page, b, test: test!, who };
}

describe("two versions of a page", () => {
  it("needs a live page and a version that differs before it starts", async () => {
    const a = await createAgency(`Split ${rnd()}`);
    const page = await save(a, "Version A");
    const b = await makeVersion.orThrow(a.actor, { id: page.id });
    await expect(makeVersion.orThrow(a.actor, { id: page.id })).rejects.toThrow(/already has/);
    await expect(makeVersion.orThrow(a.actor, { id: b.id })).rejects.toThrow(/already has/);
    await expect(startTest.orThrow(a.actor, { pageId: page.id })).rejects.toThrow(/live first/);
    await setPageLive.orThrow(a.actor, { id: page.id, live: true });
    await expect(startTest.orThrow(a.actor, { pageId: page.id })).rejects.toThrow(/still the same/);
    await expect(setPageLive.orThrow(a.actor, { id: b.id, live: true })).rejects.toThrow(/version B/);
    expect((await listPages(a.actor)).map((p) => p.id)).toEqual([page.id]);
    expect((await pageDetail(a.actor, b.id)).versionOf).toMatchObject({ id: page.id });
    // Dropped before it started: version B is gone and nothing is left behind.
    await endTest.orThrow(a.actor, { pageId: page.id, keep: "a" });
    expect(await systemDb().select().from(outboundPages).where(eq(outboundPages.id, b.id))).toHaveLength(0);
    expect((await pageDetail(a.actor, page.id)).test).toBeNull();
  });

  it("shows each visitor the same version every time, and robots always the page itself", async () => {
    const s = await running();
    for (const side of ["a", "b"] as const) {
      const want = side === "a" ? "Version A" : "Version B";
      expect(heading(await publicPage(s.page.slug, s.who(side)))).toBe(want);
      expect(heading(await publicPage(s.page.slug, s.who(side)))).toBe(want);
    }
    expect(heading(await publicPage(s.page.slug))).toBe("Version A");
    const sides = Array.from({ length: 1000 }, (_, i) => sideFor(s.test.id, `v${i}`)).filter((x) => x === "b").length;
    expect(sides).toBeGreaterThan(420);
    expect(sides).toBeLessThan(580);
  });

  it("counts visits and answers for each side, and everything lands on the page", async () => {
    const s = await running();
    for (const side of ["a", "b", "b"] as const) {
      const p = (await publicPage(s.page.slug, s.who(side)))!;
      expect(p.id).toBe(s.page.id);
      await countView(p.id, p.org.id, p.org.timezone, p.test);
    }
    const b = (await publicPage(s.page.slug, s.who("b")))!;
    await submitPage(b.slug, { answers: { name1: "Bea", mail1: "bea@x.test" } });
    await submitPage(s.page.slug, { answers: { name1: "Al", mail1: "al@x.test" } });
    const d = await pageDetail(s.actor, s.page.id);
    expect(d.test).toMatchObject({ viewsA: 1, viewsB: 2, sentA: 1, sentB: 1 });
    expect(d).toMatchObject({ views: 3, sentIn: 2 });
    const [bea] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.email, "bea@x.test")).orderBy(outboundProspects.createdAt);
    expect(bea).toMatchObject({ source: "Page: Free review", tags: ["from a"] });
  });

  it("keeping B puts its words on the page, and keeps the old ones", async () => {
    const s = await running();
    const b = (await publicPage(s.page.slug, s.who("b")))!;
    await endTest.orThrow(s.actor, { pageId: s.page.id, keep: "b" });
    for (const v of [null, s.who("a"), s.who("b")]) expect(heading(await publicPage(s.page.slug, v))).toBe("Version B");
    // Somebody who still had version B open can send it in, but it no longer counts for the test.
    await submitPage(b.slug, { answers: { name1: "Late", mail1: "late@x.test" } });
    const rows = await systemDb().select().from(outboundSubmissions).where(eq(outboundSubmissions.pageId, s.page.id));
    expect(rows).toEqual([expect.objectContaining({ testId: null, side: null })]);
    const d = await pageDetail(s.actor, s.page.id);
    expect(d.test).toBeNull();
    expect(d.past).toEqual([expect.objectContaining({ kept: "b" })]);
    const old = await pageDetail(s.actor, s.b.id);
    expect((old.page.blocks[0] as { heading: string }).heading).toBe("Version A");
    expect(old.page.live).toBe(false);
    // A day later that address is closed.
    await systemDb().update(outboundPageTests).set({ endedAt: new Date(Date.now() - 2 * 86400_000) }).where(eq(outboundPageTests.id, s.test.id));
    await expect(submitPage(b.slug, { answers: { name1: "Later", mail1: "later@x.test" } })).rejects.toThrow(/not found/i);
    await makeVersion.orThrow(s.actor, { id: s.page.id });
  });

  it("carries on with the page itself when version B is deleted or the page goes offline", async () => {
    const s = await running();
    const b = (await publicPage(s.page.slug, s.who("b")))!;
    await setPageLive.orThrow(s.actor, { id: s.page.id, live: false });
    await expect(submitPage(b.slug, { answers: { name1: "B", mail1: "b@x.test" } })).rejects.toThrow(/not found/i);
    await setPageLive.orThrow(s.actor, { id: s.page.id, live: true });
    await deletePage.orThrow(s.actor, { id: s.b.id });
    expect(heading(await publicPage(s.page.slug, s.who("b")))).toBe("Version A");
    await expect(endTest.orThrow(s.actor, { pageId: s.page.id, keep: "b" })).rejects.toThrow(/deleted/);
    await endTest.orThrow(s.actor, { pageId: s.page.id, keep: "a" });
  });

  it("is out of reach for another business", async () => {
    const s = await running();
    const o = await createAgency(`Split ${rnd()}`);
    for (const f of [() => makeVersion.orThrow(o.actor, { id: s.page.id }), () => startTest.orThrow(o.actor, { pageId: s.page.id }), () => endTest.orThrow(o.actor, { pageId: s.page.id, keep: "b" })]) await expect(f()).rejects.toThrow(/not found/i);
  });
});

describe("the verdict", () => {
  it("waits for enough visits, then only calls a difference that's unlikely to be luck", () => {
    expect(verdict({ views: 0, sent: 0 }, { views: 0, sent: 0 })).toBe("early");
    expect(verdict({ views: 50, sent: 1 }, { views: 50, sent: 20 })).toBe("early");
    expect(verdict({ views: 500, sent: 3 }, { views: 500, sent: 4 })).toBe("early");
    expect(verdict({ views: 200, sent: 10 }, { views: 200, sent: 13 })).toBe("even");
    expect(verdict({ views: 500, sent: 25 }, { views: 500, sent: 50 })).toBe("b");
    expect(verdict({ views: 500, sent: 50 }, { views: 500, sent: 25 })).toBe("a");
    expect(verdict({ views: 100, sent: 140 }, { views: 100, sent: 130 })).toBe("even");
  });
});

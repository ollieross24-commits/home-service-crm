import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { outboundDeals, outboundPageSources, outboundSubmissions } from "@/server/db/schema";
import { countView, formStarted, pageNumbers, savePage, setPageLive, submitPage } from "@/server/domain/outbound";
import { setOwnProspectsOnly } from "@/server/domain/outbound/sharing";
import { BLOG, DIRECT, OTHERS } from "@/lib/page-numbers";
import { DEFAULT_STYLE, newBlock, newField, startForm, type Block, type PageForm } from "@/lib/landing-pages";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

const rnd = () => Math.random().toString(36).slice(2, 8);
const hero = { ...newBlock("hero", "hero1"), heading: "Hi", side: "form" } as Block;
async function setup() {
  const a = await createAgency(`Numbers ${rnd()}`);
  const make = async (form: Partial<PageForm> = {}, blocks: Block[] = [hero], name = "Free review") => {
    const p = await savePage.orThrow(a.actor, { kind: "page", name, blocks, form: startForm("Acme", { fields: [newField("name", "name1"), newField("email", "mail1")], consent: "", ...form }), style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
    await setPageLive.orThrow(a.actor, { id: p.id, live: true });
    return p;
  };
  const visit = (id: string, source: string, phone = false) => countView(id, a.organizationId, a.actor.timezone, null, { source, phone });
  const fill = async (slug: string, via: string, phone = false) => {
    const mail1 = `p${rnd()}${rnd()}@x.test`;
    await submitPage(slug, { answers: { name1: "Bea", mail1 }, via }, null, phone);
    const [s] = await systemDb().select().from(outboundSubmissions).where(eq(outboundSubmissions.organizationId, a.organizationId)).orderBy(sql`created_at desc`).limit(1);
    return s;
  };
  return { ...a, make, visit, fill };
}
const lines = (r: { sources: { name: string; visits: number; filled: number }[] }) => r.sources.map((s) => [s.name, s.visits, s.filled]);

describe("numbers of a landing page", () => {
  it("puts visits, starts and answers side by side by source and device", async () => {
    const s = await setup();
    const p = await s.make();
    for (const [source, phone] of [["Facebook", true], ["Facebook", true], ["Facebook", false], ["Google", false], ["", false]] as const) await s.visit(p.id, source, phone);
    await formStarted(p.slug, { source: "Facebook", phone: true });
    await formStarted(p.slug, { source: "Google", phone: false });
    await s.fill(p.slug, "Facebook", true);
    await s.fill(p.slug, BLOG);
    const r = await pageNumbers(s.actor, p.id, 30);
    expect(r.now).toEqual({ visits: 5, filled: 2 });
    expect(lines(r)).toEqual([["Facebook", 3, 1], [DIRECT, 1, 0], ["Google", 1, 0], [BLOG, 0, 1]]);
    expect([r.phone, r.computer]).toEqual([{ visits: 2, filled: 1 }, { visits: 3, filled: 1 }]);
    expect(r.steps).toEqual({ started: 2, met: 0, won: 0, monthly: 0 });
    expect([r.buckets.length, r.buckets.at(-1)]).toEqual([30, expect.objectContaining({ visits: 5, filled: 2 })]);
  });

  it("follows people to a meeting and a deal, only from the moment they filled it in", async () => {
    const s = await setup();
    const p = await s.make();
    const [a, b, c] = [await s.fill(p.slug, "Google"), await s.fill(p.slug, "Google"), await s.fill(p.slug, "Google")];
    await systemDb().execute(sql`insert into outbound_bookings (organization_id, prospect_id, title, starts_at, ends_at) values (${s.organizationId}, ${a.prospectId}, 'Talk', now() + interval '1 day', now() + interval '25 hours')`);
    const deal = async (prospectId: string, closedAt: Date) => {
      const [stage] = await systemDb().execute<{ id: string; pipeline_id: string }>(sql`select id, pipeline_id from outbound_stages where organization_id = ${s.organizationId} limit 1`);
      const cols = stage ? { stageId: stage.id, pipelineId: stage.pipeline_id } : {};
      await systemDb().insert(outboundDeals).values({ organizationId: s.organizationId, prospectId, name: "Site", status: "won", monthlyCents: 30000, closedAt, ...cols } as never);
    };
    await deal(b.prospectId!, new Date(Date.now() + 1000));
    // Already a client before they filled it in, so this page didn't bring them.
    await deal(c.prospectId!, new Date(Date.now() - 5 * 86400_000));
    expect((await pageNumbers(s.actor, p.id, 30)).steps).toEqual({ started: 3, met: 2, won: 1, monthly: 30000 });
  });

  it("keeps to the days asked, and compares with the ones before", async () => {
    const s = await setup();
    const p = await s.make();
    await s.visit(p.id, "Google");
    for (const [ago, n] of [[10, 4], [100, 9]]) {
      await systemDb().execute(sql`insert into outbound_page_days (organization_id, page_id, day, views) values (${s.organizationId}, ${p.id}, current_date - ${ago}::int, ${n})`);
      await systemDb().execute(sql`insert into outbound_page_sources (organization_id, page_id, day, source, phone, views) values (${s.organizationId}, ${p.id}, current_date - ${ago}::int, 'Bing', false, ${n})`);
    }
    const week = await pageNumbers(s.actor, p.id, 7);
    expect([week.now.visits, week.before.visits, lines(week)]).toEqual([1, 4, [["Google", 1, 0]]]);
    const quarter = await pageNumbers(s.actor, p.id, 90);
    expect([quarter.now.visits, quarter.before.visits]).toEqual([5, 9]);
  });

  it("follows the pages after the form, and stops when they go round in a circle", async () => {
    const s = await setup();
    const last = await s.make({}, [{ ...newBlock("text", "text1"), heading: "Thanks", body: "Talk soon" } as Block], "Thanks");
    const mid = await s.make({ after: "page", nextPageId: last.id }, [hero], "Pick a time");
    const first = await s.make({ after: "page", nextPageId: mid.id }, [hero], "Offer");
    await s.visit(mid.id, "Your other pages");
    const r = await pageNumbers(s.actor, first.id, 30);
    expect(r.next.map((n) => [n.name, n.visits, n.filled])).toEqual([["Pick a time", 1, 0], ["Thanks", 0, null]]);
    await systemDb().execute(sql`update outbound_pages set form = jsonb_set(jsonb_set(form, '{after}', '"page"'), '{nextPageId}', to_jsonb(${first.id}::text)) where id = ${mid.id}`);
    expect((await pageNumbers(s.actor, first.id, 30)).next.map((n) => n.name)).toEqual(["Pick a time"]);
  });

  it("keeps a made-up link from filling the table, and shows the long tail as one line", async () => {
    const s = await setup();
    const p = await s.make();
    for (let i = 0; i < 45; i++) await s.visit(p.id, `Link ${i}`);
    await s.visit(p.id, "Link 3");
    const rows = await systemDb().select().from(outboundPageSources).where(eq(outboundPageSources.pageId, p.id));
    expect(rows.length).toBe(41);
    expect(rows.find((r) => r.source === OTHERS)!.views).toBe(5);
    const r = await pageNumbers(s.actor, p.id, 30);
    expect(r.sources.slice(0, 2).map((x) => [x.name, x.visits])).toEqual([[OTHERS, 5], ["Link 3", 2]]);
    expect(r.sources.at(-1)).toEqual({ name: "29 others", visits: 29, filled: 0 });
    expect(r.sources.reduce((n, x) => n + x.visits, 0)).toBe(46);
  });

  it("counts a start only for a live page with a form", async () => {
    const s = await setup();
    const p = await s.make({}, [{ ...newBlock("text", "text1"), heading: "Hi", body: "Words" } as Block]);
    const off = await s.make();
    await setPageLive.orThrow(s.actor, { id: off.id, live: false });
    for (const slug of [p.slug, off.slug, "no-such-page", "'; drop table x"]) await formStarted(slug, { source: "Google", phone: false });
    expect(await systemDb().select().from(outboundPageSources).where(eq(outboundPageSources.organizationId, s.organizationId))).toEqual([]);
  });

  it("is only for this business, and money only for people who see reports", async () => {
    const [a, b] = [await setup(), await setup()];
    const p = await a.make();
    await expect(pageNumbers(b.actor, p.id, 30)).rejects.toThrow(/not found/i);
    const washer = await createOrgWithOwner(`Washer ${rnd()}`);
    await expect(pageNumbers(washer.actor, p.id, 30)).rejects.toThrow();
    const tech = await addMember(a.actor, "technician", "Tim Tech");
    await expect(pageNumbers(tech.actor, p.id, 30)).rejects.toThrow();
    const rep = await addMember(a.actor, "sales", "Sal Sales");
    const got = await a.fill(p.slug, "Google");
    expect((await pageNumbers(rep.actor, p.id, 30)).steps.monthly).toBeNull();
    // Someone who only sees their own prospects still sees how the page does, as numbers and never as names.
    await setOwnProspectsOnly.orThrow(a.actor, { on: true } as never);
    const r = await pageNumbers({ ...rep.actor, ownProspectsOnly: true }, p.id, 30);
    expect(r.now.filled).toBe(1);
    expect(JSON.stringify(r)).not.toContain(got.prospectId!);
  });
});

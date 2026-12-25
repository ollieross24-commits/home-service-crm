import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { GET as proof } from "@/app/api/site/[id]/route";
import { appUrl } from "@/lib/app-url";
import { cleanHost, isWholeDomain } from "@/lib/own-address";
import { systemDb, type Tx } from "@/server/db/client";
import { notifications, organizations, outboundProspects, outboundSites } from "@/server/db/schema";
import { addProspect, blogHome, checkAddress, liveBlogs, recheckSites, removeSite, saveBlog, saveBookingType, savePage, savePost, publishPost, saveSite, setPageLive, yourAddress } from "@/server/domain/outbound";
import { varsFor } from "@/server/domain/outbound/messages";
import { siteProof, whatIsWrong } from "@/server/domain/outbound/sites";
import { isSquallHost, publicBase, routeOn, siteAt, urlOn } from "@/server/own-address";
import type { Deps } from "@/server/integrations/site-fetch";
import { DEFAULT_STYLE, TEMPLATES } from "@/lib/landing-pages";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

vi.mock("next/server", async (real) => ({ ...(await real<typeof import("next/server")>()), after: () => {} }));

const rnd = () => Math.random().toString(36).slice(2, 9);
type Actor = Parameters<typeof savePage.orThrow>[0];
let answer: (req: http.IncomingMessage, res: http.ServerResponse) => void = () => {};
const server = http.createServer((q, s) => answer(q, s));
let deps: Deps;
beforeAll(async () => {
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  deps = { resolve: async () => [{ address: "127.0.0.1", family: 4 }], allowed: () => true, port: (server.address() as AddressInfo).port };
});
afterAll(() => void server.close());
beforeEach(() => {
  // What Squall itself answers there.
  answer = async (q, s) => {
    const r = await proof(new Request(`http://x${q.url}`, { headers: { host: q.headers.host! } }), { params: Promise.resolve({ id: q.url!.split("/").pop()! }) });
    s.writeHead(r.status).end(await r.text());
  };
});
afterEach(() => vi.unstubAllEnvs());

const makePage = async (actor: Actor, live = true) => {
  const t = TEMPLATES.find((x) => x.kind === "page")!.make("Test");
  const slug = `pg-${rnd()}`;
  const { id } = await savePage.orThrow(actor, { kind: "page", name: "Audit", slug, blocks: t.blocks, form: t.form, style: DEFAULT_STYLE, listed: false, description: "", pixelId: "", tag: "", listId: "", ownerId: "" });
  if (live) await setPageLive.orThrow(actor, { id, live: true });
  return { id, slug };
};
const booking = (actor: Actor) => saveBookingType.orThrow(actor, { name: "Intro call", minutes: 60, stepMinutes: 60, how: "phone", hostIds: [actor.userId!], hours: { mon: [["09:00", "17:00"]] }, noticeHours: 0, horizonDays: 60, questions: [], reminders: [], active: true } as never) as Promise<{ id: string; slug: string }>;
const connect = async (v: { home?: "nothing" | "page" | "shop" | "blog"; homePageId?: string } = {}) => {
  const a = await createAgency(`Own ${rnd()}`);
  const host = `go.${rnd()}.example.com`;
  return { ...a, host, save: (x = v) => saveSite.orThrow(a.actor, { host, ...x }) };
};
const at = (host: string, path: string) => proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { host } }));
const leads = (r: Response) => r.headers.get("x-middleware-rewrite") && new URL(r.headers.get("x-middleware-rewrite")!).pathname;

describe("writing an address down", () => {
  it("takes the name out of what's pasted, and knows a whole domain", () => {
    expect(cleanHost(" https://Go.Example.com/some?x=1 ")).toBe("go.example.com");
    for (const bad of ["", "localhost", "example", "127.0.0.1", "go example.com", "javascript:alert(1)", "http://a:b@example.com", "example.com:8080", "a_b.example.com"]) expect(cleanHost(bad), bad).toBeNull();
    expect(["example.com", "www.example.com", "example.co.uk"].every(isWholeDomain)).toBe(true);
    expect(["go.example.com", "go.example.co.uk"].some(isWholeDomain)).toBe(false);
  });

  it("refuses Squall's own names, somebody else's address, and people who don't manage settings", async () => {
    const a = await connect();
    vi.stubEnv("APP_URL", "https://app.squall.test");
    for (const host of ["app.squall.test", "anything.vercel.app"]) {
      expect(isSquallHost(host)).toBe(true);
      await expect(saveSite.orThrow(a.actor, { host })).rejects.toThrow(/Squall's own/);
    }
    await a.save();
    const b = await createAgency(`Own ${rnd()}`);
    await expect(saveSite.orThrow(b.actor, { host: a.host })).rejects.toThrow(/already in use/);
    const { actor: rep } = await addMember(a.actor, "sales", "Rita Rep");
    await expect(saveSite.orThrow(rep, { host: `x.${rnd()}.example.com` })).rejects.toThrow();
    await expect(removeSite.orThrow(rep, {})).rejects.toThrow();
    await expect(checkAddress(rep, deps)).rejects.toThrow();
    expect((await yourAddress(rep)).canChange).toBe(false);
    // A business that isn't the platform owner's agency has no such thing.
    const c = await createOrgWithOwner();
    await expect(saveSite.orThrow(c.actor, { host: `x.${rnd()}.example.com` })).rejects.toThrow();
  });

  it("waits until Squall's own address is fixed, because Vercel would move it", async () => {
    const a = await connect();
    vi.stubEnv("VERCEL", "1");
    expect((await yourAddress(a.actor)).squallMoves).toBe(true);
    await expect(a.save()).rejects.toThrow(/APP_URL/);
    vi.stubEnv("APP_URL_SET", "1");
    await a.save();
    // Once it's added, Vercel names it as the project's own. That may not turn it into Squall's address.
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", a.host);
    expect(isSquallHost(a.host)).toBe(false);
    expect((await at(a.host, "/login")).status).toBe(404);
    // Without APP_URL it is Squall's, and then nothing pretends otherwise.
    vi.stubEnv("APP_URL", "");
    expect(isSquallHost(a.host)).toBe(true);
    expect(await whatIsWrong({ id: a.organizationId, host: a.host }, deps)).toMatch(/Squall itself uses this address/);
  });

  it("only opens a page of its own", async () => {
    const a = await connect();
    const b = await createAgency(`Own ${rnd()}`);
    const theirs = await makePage(b.actor);
    await expect(a.save({ home: "page", homePageId: theirs.id })).rejects.toThrow();
    await expect(a.save({ home: "page" })).rejects.toThrow(/Pick the page/);
  });
});

describe("checking that it leads here", () => {
  it("counts only once Squall answers there, and a new name starts over", async () => {
    const a = await connect();
    await a.save();
    expect(await publicBase(a.organizationId)).toBe(appUrl());
    expect(await checkAddress(a.actor, deps)).toEqual({ problem: null });
    expect(await publicBase(a.organizationId)).toBe(urlOn(a.host));
    expect(await yourAddress(a.actor)).toMatchObject({ site: { host: a.host, connected: true }, base: urlOn(a.host) });
    // The same name again keeps it. Another one has to prove itself.
    await a.save({ home: "shop" });
    expect((await yourAddress(a.actor)).site?.connected).toBe(true);
    await saveSite.orThrow(a.actor, { host: `new.${a.host}` });
    expect(await publicBase(a.organizationId)).toBe(appUrl());
    await removeSite.orThrow(a.actor, {});
    expect((await yourAddress(a.actor)).site).toBeNull();
  });

  it("says what's wrong", async () => {
    const a = await connect();
    const { id } = await a.save();
    const s = { id, host: a.host };
    answer = (_q, r) => void r.writeHead(200).end("Some other website");
    expect(await whatIsWrong(s, deps)).toMatch(/doesn't lead to Squall/);
    answer = (_q, r) => void r.writeHead(301, { location: "https://elsewhere.example.org/x" }).end();
    expect(await whatIsWrong(s, deps)).toMatch(/on to elsewhere\.example\.org/);
    // The proof of another address isn't this one's.
    answer = (_q, r) => void r.writeHead(200).end(siteProof("00000000-0000-4000-8000-000000000000"));
    expect(await whatIsWrong(s, deps)).toMatch(/doesn't lead to Squall/);
    expect(await whatIsWrong(s, { ...deps, resolve: async () => Promise.reject(Object.assign(new Error("x"), { code: "ENOTFOUND" })) })).toMatch(/Nothing answers there/);
    // It never looks inside our own network.
    expect(await whatIsWrong(s, { ...deps, allowed: () => false })).toMatch(/public website/);
  });

  it("answers the proof only at the address it belongs to", async () => {
    const a = await connect();
    const { id } = await a.save();
    const ask = (host: string, of: string) => proof(new Request("http://x/", { headers: { host } }), { params: Promise.resolve({ id: of }) });
    expect(await (await ask(a.host, id)).text()).toBe(siteProof(id));
    expect((await ask("localhost:3000", id)).status).toBe(404);
    expect((await ask(a.host, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("stops using it in links when it breaks, and tells the owner once", async () => {
    await systemDb().delete(outboundSites);
    const a = await connect();
    await a.save();
    await checkAddress(a.actor, deps);
    answer = (_q, r) => void r.writeHead(500).end();
    expect(await recheckSites(deps)).toMatchObject({ checked: 1, broken: 1 });
    await recheckSites(deps);
    expect(await publicBase(a.organizationId)).toBe(appUrl());
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.organizationId, a.organizationId), eq(notifications.type, "outbound.site")));
    expect(told).toHaveLength(1);
    expect(told[0].title).toBe(`${a.host} stopped working`);
  });
});

describe("what the address shows", () => {
  it("opens the agency's own pages and nothing else", async () => {
    const a = await connect();
    const b = await createAgency(`Own ${rnd()}`);
    const [mine, off, theirs] = [await makePage(a.actor), await makePage(a.actor, false), await makePage(b.actor)];
    const book = await booking(a.actor);
    const { blog } = await blogHome(a.actor);
    await a.save({ home: "page", homePageId: mine.id });
    const site = (await siteAt(a.host))!;
    const to = (p: string) => routeOn(site, p);
    expect(await to("/")).toBe(`/l/${mine.slug}`);
    expect(await to(`/${mine.slug}`)).toBe(`/l/${mine.slug}`);
    expect(await to(`/l/${mine.slug}`)).toBe(`/l/${mine.slug}`);
    expect(await to(`/b/${book.slug}`)).toBe(`/b/${book.slug}`);
    expect(await to(`/blog/${blog.slug}`)).toBe(`/blog/${blog.slug}`);
    expect(await to(`/blog/${blog.slug}/feed.xml`)).toBe(`/blog/${blog.slug}/feed.xml`);
    expect(await to("/blog")).toBe(`/blog/${blog.slug}`);
    for (const p of [`/${off.slug}`, `/l/${off.slug}`, `/${theirs.slug}`, `/l/${theirs.slug}`]) expect(await to(p), p).toBeNull();
    // Private links check themselves.
    for (const p of ["/order/abc.def", "/order/abc/cancel", "/b/m/abc", "/learn/c/abc", "/p/proposal/abc", "/p/report/abc", "/stop/abc", "/go/abc", "/file/abc", "/api/page-image/abc", "/api/form-file/abc", "/api/logo/abc", "/robots.txt"]) expect(await to(p), p).toBe(p);
    // The app, its sign-in and every other business stay out.
    for (const p of ["/login", "/sign-in", "/dashboard", "/outbound", "/outbound/pages", "/admin", "/settings/integrations", "/api/auth/session", "/api/auth/sign-in/email", "/api/cron/daily", "/api/files/x", "/api/export/x", "/api/webhooks/stripe", "/api/mcp", "/p/invoice/abc", "/p/hub/abc", "/p/affiliate/abc", "/f/abc", "/chat.js", "/embed.js", "/manifest.webmanifest", "/order", "/b/m", "/order/../login", "/order/%2e%2e/login", "/b//m", "/constructor/x", "/__proto__/x", "/api/form-file"]) expect(await to(p), p).toBeNull();
    await systemDb().update(organizations).set({ suspendedAt: new Date() }).where(eq(organizations.id, a.organizationId));
    const closed = (await siteAt(a.host))!;
    expect(await routeOn(closed, "/")).toBeNull();
    expect(await routeOn(closed, `/order/abc`)).toBeNull();
  });

  it("goes through the proxy: rewrites, closes, and leaves Squall's own address alone", async () => {
    const a = await connect();
    const p = await makePage(a.actor);
    await a.save({ home: "nothing" });
    const page = await at(a.host, `/${p.slug}?utm_source=x`);
    expect(leads(page)).toBe(`/l/${p.slug}`);
    expect(page.headers.get("x-middleware-rewrite")).toContain("utm_source=x");
    // The rest of their domain may not be ready for https.
    expect(page.headers.get("strict-transport-security")).toBe("max-age=63072000");
    const none = await at(`${a.host.toUpperCase()}.:443`, "/login");
    expect(none.status).toBe(404);
    expect(await none.text()).not.toMatch(/squall|sign in/i);
    for (const host of ["localhost:3000", "not-connected.example.com", "home.vercel.app"]) {
      const r = await at(host, "/login");
      expect(r.headers.get("x-middleware-next"), host).toBe("1");
    }
  });
});

describe("links", () => {
  it("point at the own address only where a page opens there", async () => {
    const a = await connect();
    await booking(a.actor);
    const { id } = await addProspect.orThrow(a.actor, { company: "Guest Roofing" } as never);
    const [p] = await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id));
    const [org] = await systemDb().select().from(organizations).where(eq(organizations.id, a.organizationId));
    const vars = async () => Object.entries(await varsFor(systemDb() as unknown as Tx, org, p, null, "preview", "{{book.intro_call}}")).filter(([k]) => k.startsWith("book.")).map(([, v]) => String(v));
    expect((await vars())[0]).toMatch(new RegExp(`^${appUrl()}/b/`));
    await a.save();
    await checkAddress(a.actor, deps);
    expect((await vars())[0]).toMatch(new RegExp(`^${urlOn(a.host)}/b/`));
  });

  it("names only its own blog to search engines", async () => {
    const a = await connect();
    const bs = `blog-${rnd()}`;
    const { blog } = await blogHome(a.actor);
    await saveBlog.orThrow(a.actor, { title: "Notes", slug: bs, intro: "", style: blog.style, next: "", nextTitle: "", nextBody: "", nextButton: "" } as never);
    const { id } = await savePost.orThrow(a.actor, { title: "First", body: "Some words that say something useful.", summary: "", coverId: "", coverAlt: "", topic: "", author: "" } as never);
    await publishPost.orThrow(a.actor, { id, at: "now" });
    await a.save();
    await checkAddress(a.actor, deps);
    expect(await liveBlogs(a.organizationId)).toEqual([{ slug: bs, home: `${urlOn(a.host)}/blog/${bs}` }]);
  });
});

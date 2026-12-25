import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPublicIp, openSite } from "@/server/integrations/site-fetch";

let port = 0;
let seen: { host?: string; url?: string; cookie?: string; auth?: string }[] = [];
const server = http.createServer((req, res) => {
  seen.push({ host: req.headers.host, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization });
  const html = (body: string | Buffer, more = {}) => res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...more }).end(body);
  const go = (to: string) => res.writeHead(302, { location: to }).end();
  if (req.url === "/") return html("<title>Hello</title>", { "x-robots-tag": "noindex" });
  if (req.url === "/gz") return html(zlib.gzipSync("<title>Packed</title>"), { "content-encoding": "gzip" });
  if (req.url === "/bomb") return html(zlib.gzipSync(Buffer.alloc(40_000_000, "a")), { "content-encoding": "gzip" });
  if (req.url === "/big") return html("b".repeat(5_000_000));
  if (req.url === "/half") return html(zlib.gzipSync("<title>Most of it</title>".repeat(20_000)).subarray(0, -12), { "content-encoding": "gzip" });
  if (req.url === "/slow") return void res.writeHead(200, { "content-type": "text/html" }).write("<title>");
  if (req.url === "/cut") return void res.writeHead(200, { "content-type": "text/html", "content-length": "100" }).write("<title>", () => res.destroy());
  if (req.url === "/latin") return res.writeHead(200, { "content-type": "text/html; charset=iso-8859-1" }).end(Buffer.from("caf\u00e9", "latin1"));
  if (req.url === "/moved") return go("/");
  if (req.url === "/inside") return go("http://inside.test/");
  if (req.url === "/ip") return go("http://127.0.0.1/");
  if (req.url === "/file") return go("file:///etc/passwd");
  if (req.url === "/loop") return go("/loop");
  if (req.url === "/pdf") return res.writeHead(200, { "content-type": "application/pdf" }).end("x");
  if (req.url === "/no") return res.writeHead(403).end();
  return res.writeHead(404).end();
});
beforeAll(() => new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ((port = (server.address() as AddressInfo).port), ok()))));
afterAll(() => new Promise<void>((ok) => (server.closeAllConnections(), server.close(() => ok()))));

const names: Record<string, string[]> = { "site.test": ["127.0.0.1"], "inside.test": ["10.0.0.5"], "mixed.test": ["127.0.0.1", "169.254.169.254"] };
const open = (raw: string) =>
  openSite(raw, {
    port,
    resolve: async (h) => {
      if (!names[h]) throw Object.assign(new Error("x"), { code: "ENOTFOUND" });
      return names[h].map((address) => ({ address, family: 4 }));
    },
    // The local server stands in for the open internet.
    allowed: (ip) => ip === "127.0.0.1" || isPublicIp(ip),
  });

describe("opening a website somebody typed in", () => {
  it("knows which addresses are on the open internet", () => {
    for (const ip of ["8.8.8.8", "172.15.0.1", "2607:f8b0::1"]) expect(isPublicIp(ip), ip).toBe(true);
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "nope", ""]) expect(isPublicIp(ip), ip).toBe(false);
  });

  it("reads a page, unpacks it and follows it when it moved, taking nothing of ours along", async () => {
    seen = [];
    expect(await open("http://site.test")).toMatchObject({ ok: true, page: { html: "<title>Hello</title>", url: "http://site.test/", header: "noindex" } });
    expect(await open("http://site.test/gz")).toMatchObject({ page: { html: "<title>Packed</title>" } });
    expect(await open("http://site.test/latin")).toMatchObject({ page: { html: "café" } });
    expect(await open("http://site.test/moved")).toMatchObject({ page: { url: "http://site.test/" } });
    expect(seen.every((x) => !x.cookie && !x.auth && x.host!.startsWith("site.test"))).toBe(true);
  });

  it("tries without the lock only when no protocol was typed", async () => {
    expect(await open("site.test")).toMatchObject({ ok: true, page: { url: "http://site.test/" } });
    expect(await open("https://site.test")).toMatchObject({ ok: false });
  });

  it("never reaches inside a network, also not through a redirect or a second address", async () => {
    seen = [];
    for (const u of ["http://inside.test/", "http://mixed.test/", "http://site.test/inside"]) expect(await open(u)).toEqual({ ok: false, why: "That address doesn't lead to a public website." });
    for (const u of ["http://site.test/ip", "http://site.test/file"]) expect(await open(u)).toEqual({ ok: false, why: "It sends visitors on to an address that can't be opened." });
    expect(seen.map((x) => x.url)).toEqual(["/inside", "/ip", "/file"]);
    expect(await openSite("http://127.0.0.1/")).toEqual({ ok: false, why: "That isn't a website address." });
  });

  it("stops at two million characters, also when a small file unpacks to more", async () => {
    for (const u of ["/bomb", "/big"]) {
      const r = await open(`http://site.test${u}`);
      expect(r.ok && r.page.html.length, u).toBe(2_000_000);
    }
    expect(await open("http://site.test/half")).toMatchObject({ ok: true, page: { html: expect.stringMatching(/^<title>Most of it/) } });
  });

  it("says in plain words why a site couldn't be opened", async () => {
    expect(await open("http://site.test/loop")).toMatchObject({ why: expect.stringMatching(/circle/) });
    expect(await open("http://site.test/pdf")).toMatchObject({ why: expect.stringMatching(/a file/) });
    expect(await open("http://site.test/no")).toMatchObject({ why: expect.stringMatching(/by hand/) });
    expect(await open("http://site.test/gone")).toMatchObject({ why: "The site answered with an error (404)." });
    expect(await open("http://site.test/cut")).toMatchObject({ why: "The site didn't answer." });
    expect(await open("http://site.test/slow")).toMatchObject({ why: "The site took more than 12 seconds to answer." });
    expect(await open("http://nowhere.test/")).toMatchObject({ why: "No website was found at that address." });
  });
});

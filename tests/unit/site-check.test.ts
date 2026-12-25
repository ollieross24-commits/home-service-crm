import { describe, expect, it } from "vitest";
import { hostOf, lines, profileKind, readSite, siteAddress, tally, type SitePage } from "@/lib/site-check";

const now = new Date("2026-12-24T12:00:00Z");
const filler = "We fix roofs in every season and we answer the phone. ".repeat(8);
const page = (html: string, v: Partial<SitePage> = {}): SitePage => ({ html, url: "https://roofs.example.com/", ms: 400, header: null, ...v });
const GOOD = `<!doctype html><html><head><title>Roof repair in Charlottetown | Guest Roofing</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="Roof repair and new roofs across Queens County. Call for a free quote.">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"RoofingContractor","telephone":"9025550111"}</script></head>
<body><a href="tel:+19025550111">Call us</a><a href="/quote">Get a quote</a><p>${filler}</p><h2>What our customers say</h2><img src=a.jpg alt="A new roof"><footer>&copy; 2019-2026 Guest Roofing</footer></body></html>`;

describe("reading a front page", () => {
  it("finds everything in place on a good one", () => {
    const r = readSite(page(GOOD), "Charlottetown", now);
    expect(tally(r.results)).toEqual({ good: 12, of: 12 });
    expect(r.facts).toMatchObject({ host: "roofs.example.com", title: "Roof repair in Charlottetown | Guest Roofing", year: 2026, thin: false });
    expect(lines(r, false)).toEqual([]);
  });

  it("lists what's wrong, most important first", () => {
    const html = `<title>Home</title><meta name=robots content="noindex, nofollow"><p>${filler}</p><p>Call 902-555-0111. Follow us on Facebook.</p>${"<img src=x>".repeat(4)}<form><input type=search></form><footer>© 2018</footer>`;
    const r = readSite(page(html, { url: "http://old.example.com/", ms: 4210 }), "Montréal", now);
    expect(lines(r, false).map((x) => x.key)).toEqual(["secure", "index", "phone", "tap", "contact", "title", "description", "place", "reviews", "speed", "details", "alt", "year"]);
    expect(lines(r, false).map((x) => x.bad)).toEqual(expect.arrayContaining(['The title only says "Home"', "The site took 4.2 seconds to answer", "4 of 4 pictures have no description", "The footer still says 2018", "It doesn't mention Montréal"]));
  });

  it("doesn't take Facebook, a search box or a newsletter for a way to ask for work", () => {
    const at = (body: string) => readSite(page(`<p>${filler}</p>${body}`), null, now).results.contact;
    expect(at('<a href="https://facebook.com/x">Facebook</a><form><input type="email"><button>Sign up</button></form>')).toBe(false);
    expect(at("<form><input name=name><textarea></textarea></form>")).toBe(true);
    expect(at('<a href="https://calendly.com/x">Pick a time</a>')).toBe(true);
    expect(at('<a href="/x">Book now</a>')).toBe(true);
  });

  it("only counts what it can tell when a page builds itself in the browser", () => {
    const r = readSite(page('<title>Guest Roofing and Siding</title><div id="root"></div><script src="/app.js"></script>'), "Halifax", now);
    expect(r.facts.thin).toBe(true);
    for (const k of ["tap", "contact", "place", "reviews", "alt", "year"] as const) expect(r.results[k]).toBeUndefined();
  });

  it("reads robots words whole, from the page or its header, and accents either way", () => {
    expect(readSite(page(GOOD, { header: "noindex" }), null, now).results.index).toBe(false);
    expect(readSite(page(`<meta name="robots" content="index, max-snippet:-1"><p>${filler} Montreal</p>`), "Montréal", now).results).toMatchObject({ index: true, place: true });
  });

  it("survives broken and hostile pages quickly", () => {
    const n = 1_500_000;
    for (const html of ["<".repeat(n), "<a ".repeat(n / 3), "<script>".repeat(n / 8), "</a".repeat(n / 3), "<!--".repeat(n / 4), `<a href="${"x".repeat(n)}`, "<title>".repeat(n / 7), "&#x".repeat(n / 3), `<script type="application/ld+json">${'"@type":['.repeat(n / 9)}</script>`, "© ".repeat(n / 2), "<svg></svg >".repeat(n / 12), `<a ${Array.from({ length: n / 8 }, (_, i) => `a${i}`).join(" ")}>`, "<a href=/x>quot</a>".repeat(n / 19), "<title>a</title>".repeat(n / 16), `<script type="application/ld+json">${'"@type":["AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'.repeat(n / 49)}</script>`, "copyright 5 star rated what our ".repeat(n / 32), '"\'='.repeat(n / 3), "<a b='".repeat(n / 6)]) {
      const t = Date.now();
      readSite(page(html), "Halifax", now);
      expect(Date.now() - t, html.slice(0, 40)).toBeLessThan(2000);
    }
    expect(readSite(page("<title>A\u0000 title &#0; &lt;b&gt; that \ud800 is odd</title>"), null, now).facts.title).toBe("A title <b> that is odd");
  });
});

describe("addresses", () => {
  it("knows a profile from a website", () => {
    for (const u of ["facebook.com/x", "https://m.facebook.com/x", "www.instagram.com/x", "g.page/x", "linktr.ee/x"]) expect(profileKind(u), u).not.toBeNull();
    for (const u of ["notfacebook.com", "facebook.com.example.com", "roofs.example.com", ""]) expect(profileKind(u), u).toBeNull();
  });

  it("takes what people type and refuses what isn't a public website", () => {
    expect(siteAddress("example.com")).toBe("https://example.com/");
    expect(siteAddress(" http://www.example.com/about#x ")).toBe("http://www.example.com/about");
    expect(hostOf("www.Example.com/a")).toBe("example.com");
    for (const bad of ["", "localhost", "127.0.0.1", "http://10.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "example.com:8080", "http://a:b@example.com", "javascript:alert(1)", "file:///etc/passwd", "ftp://example.com", "two words.com", "x".repeat(400) + ".com"]) expect(siteAddress(bad), bad).toBeNull();
  });
});

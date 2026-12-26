import { describe, expect, it } from "vitest";
import { checkWords, unsupported } from "@/lib/ai-check";
import { checkedOutlook, closedIn, notPlanned, seasonFactors, type Pace } from "@/lib/ai-outlook";
import { jsonIn, onThePage, pickPages, questionsFor, readPage, siteWords } from "@/lib/ai-training";
import { forecastRevenue } from "@/lib/forecast";

describe("claims the AI wasn't told", () => {
  it("finds the ones from the first real draft", () => {
    expect(unsupported("We finished in under a week with the latest technology.", "We washed a barn in Stratford.")).toEqual(["under a week", "latest technology"]);
    expect(unsupported("It's $250 and we're fully insured.", "Windows")).toEqual(["$250", "fully insured"]);
  });
  it("accepts what it was told, however it's written, and gaps", () => {
    expect(unsupported("Windows are $1,250, and we're insured. See you at [time].", "Windows: $1250.00. Insured for $2 million.")).toEqual([]);
    expect(unsupported("Hi Sam, thanks. When suits you?", "")).toEqual([]);
  });
  it("doesn't take a customer's question as the business's word", () => {
    const asked = "Customer: are you insured and can you come within 2 days?";
    expect(unsupported("Yes, we're insured and can come within 2 days.", asked, "")).toEqual(["insured", "within 2 days"]);
    expect(unsupported("Is 3 pm good?", "Customer: could be 3 pm", "")).toEqual([]);
  });
  it("says it in words", () => {
    expect(checkWords(["$250"])).toBe('Check this before you use it. The AI wasn\'t told: "$250".');
    expect(checkWords([])).toBeNull();
  });
});

describe("reading a website", () => {
  const html = `<html><head><title>Clear View</title><meta name="description" content="Window cleaning in PEI"><style>.x{}</style></head><body><nav><a href="/services">Services</a><a href="/pricing/">Pricing</a><a href="https://other.com/pricing">Other</a><a href="/menu.pdf">PDF</a><a href="/privacy">Privacy</a><a href="/blog/hello">Post</a><a href="/">Home</a></nav><p>Bungalows start at $180 &amp; include screens.</p><script>var secret = "no"</script></body></html>`;
  it("takes the words and the site's own pages", () => {
    const p = readPage(html, "https://www.clearview.ca/");
    expect(p.title).toBe("Clear View");
    expect(p.text).toContain("Window cleaning in PEI");
    expect(p.text).toContain("Bungalows start at $180 & include screens.");
    expect(p.text).not.toMatch(/secret|\.x/);
    expect(pickPages(p.links, p.url, 5).map((u) => new URL(u).pathname)).toEqual(["/pricing/", "/services"]);
  });
  it("says a line that's on every page once", () => {
    const words = siteWords([{ url: "https://a.ca/", title: "A", text: "Call us\nWe wash roofs", links: [] }, { url: "https://a.ca/b", title: "B", text: "Call us\nWe wash decks", links: [] }]);
    expect(words.match(/Call us/g)).toHaveLength(1);
    expect(words).toContain("We wash decks");
  });
  it("keeps only facts the page says", () => {
    const page = "Bungalows start at $180 and include screens. We serve Charlottetown and Stratford.";
    expect(onThePage("Bungalows start at $180, screens included.", page)).toBe(true);
    expect(onThePage("Bungalows start at $80.", page)).toBe(false);
    expect(onThePage("They offer a lifetime guarantee on gutters.", page)).toBe(false);
  });
  it("finds the answer inside whatever a model wraps around it", () => {
    expect(jsonIn('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(jsonIn("no")).toBeNull();
  });
  it("asks each kind of business its own questions, with a key each", () => {
    for (const k of ["exterior_cleaning", "vending", "agency"] as const) {
      const q = questionsFor(k);
      expect(new Set(q.map((x) => x.key)).size).toBe(q.length);
      expect(q.map((x) => x.key)).toContain("never");
    }
  });
});

describe("the AI's assumptions", () => {
  const words = "We're closed January and February. Hiring a second tech in May, 3 houses a day. Raising prices 8% in March. About 25 jobs a month, $320 each.";
  const months = ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05"];
  const paces = ["closed", "closed", "slow", "normal", "busy", "peak", "peak", "busy", "normal", "normal", "slow", "slow"];
  it("keeps what the owner said and nothing else", () => {
    const o = checkedOutlook(
      {
        paces,
        jobsPerMonth: 25,
        averageJob: 320,
        changes: [
          { month: "2027-05", kind: "tech", label: "Second tech", qty: 3, said: "Hiring a second tech in May" },
          { month: "2027-03", kind: "price", label: "Prices up", qty: 12, said: "Raising prices 8% in March" },
          { month: "2027-04", kind: "truck", label: "New truck", qty: 9, said: "buying a new truck" },
          { month: "2031-04", kind: "tech", label: "Later", qty: 3, said: "Hiring a second tech" },
          { month: "2027-04", kind: "other", label: "Big contract", qty: 50_000, said: "Raising prices 8%" },
        ],
      },
      words,
      months,
    );
    expect(o.start).toEqual({ jobs: 25, avgCents: 32_000 });
    expect(o.changes.map((c) => [c.kind, c.qty])).toEqual([["tech", 3], ["price", 5]]); // 12 wasn't said, so the usual amount
    expect(closedIn(o.paces)).toEqual([1, 2]);
    expect(notPlanned(o.changes, [{ month: "2027-05", kind: "tech" }]).map((c) => c.kind)).toEqual(["price"]);
  });
  it("doesn't close a business that never said it closes, or make up its size", () => {
    const o = checkedOutlook({ paces, jobsPerMonth: 90, averageJob: 700 }, "Busy in summer.", months);
    expect(closedIn(o.paces)).toEqual([]);
    expect(o.start).toBeNull();
    expect(checkedOutlook({ paces: "junk", changes: "junk" }, "", months)).toEqual({ paces: Array(12).fill("normal"), changes: [], start: null });
  });
});

describe("a forecast that knows the seasons", () => {
  const paces: Pace[] = ["slow", "slow", "slow", "normal", "busy", "peak", "peak", "busy", "normal", "normal", "slow", "slow"];
  const f = seasonFactors(paces)!;
  it("averages one over the open months", () => {
    expect(f.reduce((a, b) => a + b) / 12).toBeCloseTo(1);
    expect(seasonFactors(Array(12).fill("normal"))).toBeUndefined();
  });
  const hist = (keys: string[], cents: (m: number) => number) => keys.map((k) => ({ key: k, cents: Math.round(cents(Number(k.slice(5)))) }));
  it("puts summer above winter without inventing growth", () => {
    const flat = forecastRevenue(hist(["2026-09", "2026-10", "2026-11"], () => 800_000), 12, { seasons: f });
    if (flat.status !== "ready") throw new Error("locked");
    expect(flat.growth).toBe(0);
    const by = new Map(flat.months.map((m) => [m.key, m.expected]));
    expect(by.get("2027-06")!).toBeGreaterThan(by.get("2027-01")! * 2);
  });
  it("drops a season the real months don't show", () => {
    const keys = Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
    const flat = forecastRevenue(hist(keys, () => 800_000), 12, { seasons: f });
    const real = forecastRevenue(hist(keys, (m) => 800_000 * f[m - 1]), 12, { seasons: f });
    if (flat.status !== "ready" || real.status !== "ready") throw new Error("locked");
    const spread = (x: typeof flat) => Math.max(...x.months.map((m) => m.expected)) / Math.min(...x.months.map((m) => m.expected));
    expect(spread(flat)).toBeCloseTo(1, 1);
    expect(spread(real)).toBeGreaterThan(2);
  });
  it("changes nothing for a forecast without them", () => {
    const h = hist(["2026-08", "2026-09", "2026-10", "2026-11"], (m) => m * 100_000);
    expect(forecastRevenue(h, 12, { seasons: undefined })).toEqual(forecastRevenue(h, 12));
  });
});

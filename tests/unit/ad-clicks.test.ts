import { afterEach, describe, expect, it, vi } from "vitest";
import { CLICK_DAYS, GOALS, adClick, clickIn, googleRows, keepClick, metaEvents, readClick } from "@/lib/ad-clicks";

const now = Date.UTC(2026, 11, 25, 12);
const G = "Cj0KCQiA_test-click.1234";

describe("the mark on a link", () => {
  it("finds Google's and Facebook's, and only the right shape", () => {
    expect(clickIn(new URLSearchParams(`utm_source=x&gclid=${G}`), now)).toEqual({ kind: "gclid", id: G, at: now });
    expect(clickIn(new URLSearchParams("fbclid=IwAR2F4-dbP0l7Mn1IawQQ"), now)).toMatchObject({ kind: "fbclid" });
    expect(clickIn(new URLSearchParams(`fbclid=IwAR2F4-dbP0l7Mn1IawQQ&wbraid=${G}`), now)).toMatchObject({ kind: "wbraid" });
    for (const bad of ["", "short", "=HYPERLINK(1)", "-2+3+cmd|calc", `${G}"`, `${G}\n1`, "a".repeat(501)]) expect(clickIn(new URLSearchParams({ gclid: bad }), now)).toBeNull();
  });
  it("doesn't trust what a browser says about it", () => {
    expect(readClick({ kind: "gclid", id: G, at: now + 9e9 }, now)?.at).toBe(now);
    for (const bad of [null, "x", [], { kind: "constructor", id: G, at: now }, { kind: "gclid", id: { toString: () => G }, at: now }, { kind: "gclid", id: G }, { kind: "gclid", id: G, at: now - (CLICK_DAYS + 1) * 86_400_000 }]) expect(readClick(bad, now)).toBeNull();
  });
});

describe("in the browser", () => {
  afterEach(() => vi.unstubAllGlobals());
  const browser = (blocked = false) => {
    const kept = new Map<string, string>();
    const no = () => { throw new Error("blocked"); };
    const at = { search: "" };
    vi.stubGlobal("window", { location: at });
    vi.stubGlobal("sessionStorage", blocked ? { getItem: no, setItem: no } : { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    return at;
  };
  it("keeps it for the next pages, until another ad is tapped", () => {
    const at = browser();
    at.search = `?gclid=${G}`;
    keepClick();
    const first = adClick();
    at.search = "";
    keepClick();
    expect(adClick()).toEqual(first);
    at.search = "?gclid=another-click-5678";
    keepClick();
    expect(adClick()).toMatchObject({ id: "another-click-5678" });
  });
  it("reads the link itself when nothing can be kept", () => {
    const at = browser(true);
    at.search = `?gclid=${G}`;
    keepClick();
    expect(adClick()).toMatchObject({ kind: "gclid", id: G });
  });
});

it("writes the lines Google reads", () => {
  const rows = googleRows([
    { kind: "gclid", clickId: G, name: "New client", at: new Date(now), valueCents: 1_250_050, currency: "cad", id: "r1" },
    { kind: "wbraid", clickId: "Wbraid123456", name: "Lead", at: new Date(now), valueCents: null, currency: "cad", id: "r2" },
  ]);
  expect(rows[1]).toEqual([G, "", "", "New client", "2026-12-25T12:00:00Z", "12500.50", "CAD", "r1"]);
  expect(rows[2]).toEqual(["", "", "Wbraid123456", "Lead", "2026-12-25T12:00:00Z", "", "", "r2"]);
  for (const h of rows[0]) expect(h).toMatch(/^[A-Za-z_]/);
});

it("tells Meta about the tap and nothing about the person", () => {
  const base = { at: new Date(now), clickId: "IwAR2F4-dbP0l7Mn1IawQQ", clickedAt: new Date(now - 60_000), page: "https://x.test/l/a", agent: "Safari", currency: "cad" };
  const [lead, won] = metaEvents([{ ...base, id: "r1", goal: "lead", valueCents: null }, { ...base, id: "r2", goal: "won", valueCents: 50_000 }]);
  expect(lead).toEqual({ event_name: "Lead", event_time: now / 1000, event_id: "r1", action_source: "website", event_source_url: "https://x.test/l/a", user_data: { fbc: `fb.1.${now - 60_000}.IwAR2F4-dbP0l7Mn1IawQQ`, client_user_agent: "Safari" } });
  expect(won).toMatchObject({ event_name: "Subscribe", custom_data: { value: 500, currency: "CAD" } });
  expect(new Set(metaEvents(GOALS.map((goal) => ({ ...base, id: goal, goal, valueCents: 1 }))).map((e) => e.event_name)).size).toBe(GOALS.length);
});

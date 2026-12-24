import { describe, expect, it } from "vitest";
import { BLANK, STARTS, cleanChoice, fillBody, isExpired, newItem, proposalProblem, proposalTotals, shownStatus } from "@/lib/proposals";

const item = (cents: number, x: object = {}) => ({ ...newItem(false), name: "Line", cents, ...x });

describe("proposals", () => {
  it("adds up once and monthly apart, with tax, and only counts extras they picked", () => {
    const extra = item(5000, { optional: true, monthly: true });
    const body = { items: [item(100_000, { quantity: 2 }), item(20_000, { monthly: true }), extra], taxBps: 1500 };
    expect(proposalTotals(body, [])).toEqual({ once: { subtotal: 200_000, tax: 30_000, total: 230_000 }, monthly: { subtotal: 20_000, tax: 3000, total: 23_000 } });
    expect(proposalTotals(body, [extra.id]).monthly.total).toBe(28_750);
  });

  it("only takes choices that are really on offer", () => {
    const a = item(1, { optional: true });
    const b = item(1);
    expect(cleanChoice({ items: [a, b] }, [b.id, a.id, "nope", a.id])).toEqual([a.id]);
  });

  it("won't go out half finished", () => {
    const ok = { title: "T", body: { ...BLANK, items: [item(100)] } };
    expect(proposalProblem(ok)).toBeNull();
    expect(proposalProblem({ ...ok, title: " " })).toMatch(/title/);
    expect(proposalProblem({ ...ok, body: BLANK })).toMatch(/paying for/);
    expect(proposalProblem({ ...ok, body: { ...BLANK, items: [item(0)] } })).toMatch(/price/);
    expect(proposalProblem({ ...ok, body: { ...ok.body, terms: "For {{company}}" } })).toBe("Fill in {{company}}");
    expect(proposalProblem({ ...ok, body: { ...ok.body, sections: [{ id: "abcd", heading: "When", text: "Ready [How many weeks] after" }] } })).toBe("Fill in [How many weeks]");
  });

  it("fills in what it knows, and leaves a visible gap for what it doesn't", () => {
    const f = fillBody("For {{company}}", { ...BLANK, terms: "Hi {{first_name}}" }, { company: "MacPhee Plumbing", first_name: "" });
    expect(f.title).toBe("For MacPhee Plumbing");
    expect(f.body.terms).toBe("Hi {{first_name}}");
    for (const s of STARTS) expect(fillBody(s.title, s.make(), { company: "A" }).title).not.toContain("{{");
  });

  it("is good through its last day", () => {
    const p = { status: "sent", validUntil: "2026-12-24", firstOpenedAt: null };
    expect(isExpired(p, "2026-12-24")).toBe(false);
    expect(shownStatus(p, "2026-12-25")).toBe("expired");
    expect(shownStatus({ ...p, firstOpenedAt: new Date() }, "2026-12-24")).toBe("opened");
    expect(shownStatus({ ...p, status: "signed" }, "2027-01-01")).toBe("signed");
  });
});

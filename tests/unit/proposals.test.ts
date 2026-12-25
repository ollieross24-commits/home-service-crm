import { describe, expect, it } from "vitest";
import { BLANK, STARTS, cleanChoice, dueAtSigning, fillBody, isExpired, newItem, payWords, proposalProblem, proposalTotals, shownStatus } from "@/lib/proposals";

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

  it("works out what's due at signing the way the invoice does", () => {
    const [once, extra, month] = [item(10_001), item(5000, { optional: true }), item(3333, { monthly: true })];
    const body = { items: [once, extra, month], taxBps: 1500 };
    const due = (percent: number, firstMonth: boolean, chosen: string[] = []) => dueAtSigning({ ...body, pay: { percent, firstMonth } }, chosen);
    expect(dueAtSigning(body, [])).toEqual({ now: 0, total: 0 });
    expect(due(0, false)).toEqual({ now: 0, total: 0 });
    expect(due(50, false)).toEqual({ now: 5751, total: 11_501 });
    expect(due(100, true)).toEqual({ now: 15_334, total: 15_334 });
    expect(due(0, true)).toEqual({ now: 3833, total: 15_334 });
    expect(due(100, false, [extra.id])).toEqual({ now: 17_251, total: 17_251 });
    expect(dueAtSigning({ items: [item(200)], taxBps: 0, pay: { percent: 10, firstMonth: false } }, [])).toEqual({ now: 0, total: 0 });
    expect(payWords({ ...body, pay: { percent: 50, firstMonth: true } })).toBe("50% of the one-time price and the first month");
    expect(payWords({ items: [month], pay: { percent: 100, firstMonth: true } })).toBe("The first month");
  });
});

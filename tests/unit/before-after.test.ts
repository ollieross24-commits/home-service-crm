import { describe, expect, it } from "vitest";
import { invoiceBaLayout, pairPhotos } from "@/lib/before-after";

const p = (id: string, kind: string, t: number) => ({ id, kind, createdAt: new Date(2026, 0, 1, 0, t) });

describe("pairPhotos", () => {
  it("matches the first before with the first after, in the order taken", () => {
    const out = pairPhotos([p("a2", "photo_after", 5), p("b2", "photo_before", 2), p("b1", "photo_before", 1), p("a1", "photo_after", 4), p("o", "photo", 3)]);
    expect(out).toEqual([
      { before: "b1", after: "a1" },
      { before: "b2", after: "a2" },
    ]);
  });
  it("leaves out a photo with no partner", () => {
    expect(pairPhotos([p("b1", "photo_before", 1), p("b2", "photo_before", 2), p("a1", "photo_after", 3)])).toEqual([{ before: "b1", after: "a1" }]);
    expect(pairPhotos([p("b1", "photo_before", 1)])).toEqual([]);
    expect(pairPhotos([])).toEqual([]);
  });
});

describe("invoiceBaLayout", () => {
  it("is off until the business turns it on", () => {
    expect(invoiceBaLayout(null, undefined)).toBeNull();
    expect(invoiceBaLayout(null, { layout: "polaroid", onInvoices: false })).toBeNull();
    expect(invoiceBaLayout(null, { layout: "polaroid", onInvoices: true })).toBe("polaroid");
    expect(invoiceBaLayout(null, { onInvoices: true })).toBe("slider");
  });
  it("lets one invoice choose its own look, or none", () => {
    expect(invoiceBaLayout("stacked", { layout: "polaroid", onInvoices: false })).toBe("stacked");
    expect(invoiceBaLayout("none", { layout: "polaroid", onInvoices: true })).toBeNull();
    expect(invoiceBaLayout("nonsense", { layout: "polaroid", onInvoices: true })).toBe("polaroid");
  });
});

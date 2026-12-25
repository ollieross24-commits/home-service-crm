import { describe, expect, it } from "vitest";
import { CARD_KEYS, FIRST_LAYOUT, inColumn, moveCard, readLayout, shownIn } from "@/lib/outbound-home";

describe("arranging the Outbound home", () => {
  it("starts the usual way, and puts up with whatever was saved before", () => {
    expect(readLayout(null)).toEqual(FIRST_LAYOUT);
    const l = readLayout({ order: ["dials", "gone", "dials", "waiting", "constructor"], hidden: ["team", "gone"], lists: ["a", "a"] });
    expect([...l.order].sort()).toEqual([...CARD_KEYS].sort());
    expect(l.order.indexOf("dials")).toBeLessThan(l.order.indexOf("waiting"));
    expect(l).toMatchObject({ hidden: ["team"], lists: ["a"] });
  });

  it("puts a card that's new since then after the one it usually follows", () => {
    const l = readLayout({ order: CARD_KEYS.filter((k) => k !== "todos"), hidden: [], lists: [] });
    expect(l.order).toEqual(CARD_KEYS);
  });

  it("moves a card within its column only", () => {
    const up = moveCard(FIRST_LAYOUT, "dials", -1);
    expect(inColumn(up, "main").slice(-2)).toEqual(["dials", "callbacks"]);
    expect(inColumn(up, "side")).toEqual(["pipeline", "team"]);
    expect(moveCard(FIRST_LAYOUT, "pipeline", -1)).toEqual(FIRST_LAYOUT);
    expect(moveCard(FIRST_LAYOUT, "team", 1)).toEqual(FIRST_LAYOUT);
    expect(shownIn({ ...FIRST_LAYOUT, hidden: ["team"] }, "side")).toEqual(["pipeline"]);
  });
});

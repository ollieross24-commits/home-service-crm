import { describe, expect, it } from "vitest";
import { hexA, placeBulbs, strandLength, type Strand } from "@/lib/mockup";

const strand = (over: Partial<Strand> = {}): Strand => ({ id: "s", points: [[0, 0.5], [1, 0.5]], style: "c9", palette: "warm", pattern: "solid", size: 1, ...over });

describe("light mockups", () => {
  it("spaces bulbs evenly along the whole strand, across corners", () => {
    const b = placeBulbs(strand(), 1000, 500); // C9 every 16 px over 1000 px
    expect(b.length).toBe(63);
    expect(b[1].x - b[0].x).toBeCloseTo(16);
    expect(b.every((x) => x.y === 250 && x.color === "#ffd9a0")).toBe(true);
    // a corner keeps the spacing: 0.5 + 0.5 of the width = the same count
    const bent = placeBulbs(strand({ points: [[0, 0], [0.5, 0], [0.5, 1]] }), 1000, 500);
    expect(bent.length).toBe(32 + 31);
  });

  it("follows the colours, pattern, size and icicle drops", () => {
    const multi = placeBulbs(strand({ palette: "red_green", pattern: "pairs" }), 1000, 500).slice(0, 4).map((b) => b.color);
    expect(multi).toEqual(["#ff3b30", "#ff3b30", "#30d158", "#30d158"]);
    expect(placeBulbs(strand({ custom: "#123456" }), 1000, 500)[0].color).toBe("#123456");
    const third = placeBulbs(strand({ pattern: "every_third" }), 1000, 500).slice(0, 3).map((b) => b.strength);
    expect(third).toEqual([1, 0.55, 0.55]);
    expect(placeBulbs(strand({ size: 2 }), 1000, 500)[0].r).toBeCloseTo(9);
    const icicles = placeBulbs(strand({ style: "icicle", points: [[0, 0], [0.01, 0]] }), 1000, 500);
    expect(icicles.filter((b) => b.y > 0).length).toBeGreaterThan(0);
    expect(strandLength([[0, 0], [0.5, 0]], 2)).toBeCloseTo(0.5);
    expect(hexA("#ff9f0a", 0.5)).toBe("rgba(255,159,10,0.500)");
  });
});

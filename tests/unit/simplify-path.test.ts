import { describe, expect, it } from "vitest";
import { simplifyIndexes, strokeToOutline } from "@/lib/simplify-path";

describe("strokeToOutline", () => {
  it("turns a hand-drawn square into its four corners", () => {
    const pts: { x: number; y: number }[] = [];
    const corners = [[0, 0], [200, 0], [200, 200], [0, 200], [3, 4]];
    for (let c = 0; c < corners.length - 1; c++)
      for (let i = 0; i < 20; i++) {
        const t = i / 20;
        const [ax, ay] = corners[c];
        const [bx, by] = corners[c + 1];
        pts.push({ x: ax + (bx - ax) * t + (i % 2 ? 1.5 : -1.5), y: ay + (by - ay) * t });
      }
    pts.push({ x: 3, y: 4 });
    const keep = strokeToOutline(pts);
    expect(keep).toHaveLength(4);
    const got = keep.map((i) => [Math.round(pts[i].x / 50) * 50 + 0, Math.round(pts[i].y / 50) * 50 + 0]);
    expect(got).toEqual([[0, 0], [200, 0], [200, 200], [0, 200]]);
  });

  it("caps very wiggly strokes", () => {
    const pts = Array.from({ length: 600 }, (_, i) => ({ x: Math.cos(i / 95) * 300 + (i % 3) * 6, y: Math.sin(i / 95) * 300 }));
    expect(strokeToOutline(pts, 40).length).toBeLessThanOrEqual(40);
  });

  it("keeps straight lines short", () => {
    expect(simplifyIndexes([{ x: 0, y: 0 }, { x: 5, y: 0.5 }, { x: 10, y: 0 }], 2)).toEqual([0, 2]);
  });
});

import { describe, expect, it } from "vitest";
import { haversineKm, mapsDirectionsUrls, planRoute, routeKm } from "@/lib/route-plan";

// Charlottetown-ish points along a line, east to west, given out of order.
const shop = { lat: 46.2382, lng: -63.1311 };
const p = (id: string, lng: number) => ({ id, lat: 46.2382, lng });
const stops = [p("c", -63.3), p("a", -63.15), p("e", -63.5), p("b", -63.2), p("d", -63.4)];

describe("route planner", () => {
  it("measures distance on the globe", () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.19, 1);
    expect(haversineKm(shop, shop)).toBe(0);
  });

  it("drives out from the shop in one sweep instead of zig-zagging", () => {
    const r = planRoute(stops, shop);
    expect(r.order.map((s) => s.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(r.km).toBeLessThan(routeKm(stops, shop));
  });

  it("finds a good first stop when there's no start point", () => {
    const r = planRoute(stops);
    const ids = r.order.map((s) => s.id).join("");
    expect(["abcde", "edcba"]).toContain(ids);
  });

  it("untangles a crossing route", () => {
    // Four corners of a square, given in a crossing order.
    const sq = [
      { id: "1", lat: 46.0, lng: -63.0 },
      { id: "3", lat: 46.1, lng: -62.9 },
      { id: "2", lat: 46.1, lng: -63.0 },
      { id: "4", lat: 46.0, lng: -62.9 },
    ];
    const r = planRoute(sq, { lat: 45.99, lng: -63.0 });
    expect(r.km).toBeLessThan(routeKm(sq, { lat: 45.99, lng: -63.0 }));
    expect(r.order[0].id).toBe("1");
  });

  it("handles none or one stop", () => {
    expect(planRoute([], shop)).toEqual({ order: [], km: 0 });
    expect(planRoute([p("x", -63.2)]).order.map((s) => s.id)).toEqual(["x"]);
  });

  it("splits long routes into Google Maps links of up to 10 stops", () => {
    const many = Array.from({ length: 23 }, (_, i) => p(String(i), -63.15 - i * 0.01));
    const urls = mapsDirectionsUrls(many, shop);
    expect(urls).toHaveLength(3);
    expect(urls[0]).toContain(`origin=46.238200,-63.131100`);
    expect(urls[0].split("%7C")).toHaveLength(9);
    // The second link starts where the first ended.
    const end1 = urls[0].match(/destination=([^&]+)/)![1];
    expect(urls[1]).toContain(`origin=${end1}`);
    expect(mapsDirectionsUrls([p("x", -63.2)])).toEqual(["https://www.google.com/maps/dir/?api=1&destination=46.238200,-63.200000&travelmode=driving"]);
  });
});

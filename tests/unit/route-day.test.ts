import { describe, expect, it } from "vitest";
import { byPerson, hasPin, kmLabel, linkLabel, mapsLinks, planDay } from "@/lib/route-day";
import { mapsDirectionsUrls, routeKm, type LatLng } from "@/lib/route-plan";

// Points along a street in Charlottetown, east to west.
const shop = { lat: 46.2382, lng: -63.1311 };
const job = (id: string, lng: number | null, lat: number | null = 46.2382) => ({ id, lat: lng === null ? null : lat, lng });
const ids = (stops: { job: { id: string } }[]) => stops.map((s) => s.job.id).join("");
const sum = (xs: (number | null)[]) => xs.reduce<number>((t, x) => t + (x ?? 0), 0);

/** The stop number (from 1) at a link's origin and destination, or 0 for the start point. */
function ends(url: string, stops: LatLng[], start?: LatLng) {
  const at = (key: string) => {
    const v = url.match(new RegExp(`${key}=([^&]+)`))?.[1];
    if (!v) return null;
    if (start && v === `${start.lat.toFixed(6)},${start.lng.toFixed(6)}`) return 0;
    return stops.findIndex((s) => v === `${s.lat.toFixed(6)},${s.lng.toFixed(6)}`) + 1;
  };
  return { origin: at("origin"), destination: at("destination") };
}

describe("day route", () => {
  it("knows which jobs have a map pin", () => {
    expect(hasPin(job("a", -63.2))).toBe(true);
    expect(hasPin(job("a", null))).toBe(false);
    expect(hasPin({ id: "a", lat: Number.NaN, lng: -63.2 })).toBe(false);
  });

  it("puts the day in the shortest order and says how much it saves over the booked order", () => {
    // Booked zig-zagging along the street, with one job that has no pin.
    const booked = [job("c", -63.3), job("a", -63.15), job("x", null), job("e", -63.5), job("b", -63.2), job("d", -63.4)];
    const r = planDay(booked);
    expect(["abcde", "edcba"]).toContain(ids(r.stops));
    expect(r.unpinned.map((j) => j.id)).toEqual(["x"]);
    expect(r.bookedKm).toBeCloseTo(routeKm(booked.filter(hasPin)), 9);
    expect(r.km).toBeLessThan(r.bookedKm);
    expect(r.savedKm).toBeCloseTo(r.bookedKm - r.km, 9);
    // Without a start point the first stop has no drive to it, and the drives add up to the total.
    expect(r.stops[0].legKm).toBeNull();
    expect(sum(r.stops.map((s) => s.legKm))).toBeCloseTo(r.km, 9);
    expect(r.links).toHaveLength(1);
  });

  it("starts from where you are when it knows", () => {
    const booked = [job("c", -63.3), job("a", -63.15), job("b", -63.2)];
    const r = planDay(booked, shop);
    expect(ids(r.stops)).toBe("abc");
    expect(r.stops[0].legKm).toBeGreaterThan(0);
    expect(sum(r.stops.map((s) => s.legKm))).toBeCloseTo(r.km, 9);
    expect(r.links[0].url).toContain("origin=46.238200,-63.131100");
  });

  it("keeps the booked order when it's already the shortest, rather than turning it round", () => {
    const booked = [job("a", -63.15), job("b", -63.2), job("c", -63.3)];
    const r = planDay(booked);
    expect(ids(r.stops)).toBe("abc");
    expect(r.savedKm).toBe(0);
  });

  it("never suggests a longer drive than the booked order", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let n = 0; n < 40; n++) {
      const booked = Array.from({ length: 3 + (n % 12) }, (_, i) => job(String(i), -63.1 - rand() * 0.4, 46.15 + rand() * 0.2));
      const start = n % 2 ? shop : null;
      const r = planDay(booked, start);
      expect(r.km).toBeLessThanOrEqual(r.bookedKm + 1e-9);
      expect(r.savedKm).toBeGreaterThanOrEqual(0);
      expect(r.stops.map((s) => s.job.id).sort()).toEqual(booked.map((j) => j.id).sort());
      expect(sum(r.stops.map((s) => s.legKm))).toBeCloseTo(r.km, 9);
    }
  });

  it("handles a day with nothing on the map", () => {
    const r = planDay([job("x", null), job("y", null)]);
    expect(r.stops).toEqual([]);
    expect(r.km).toBe(0);
    expect(r.links).toEqual([]);
    expect(r.unpinned.map((j) => j.id)).toEqual(["x", "y"]);
  });

  it("labels Google Maps links with the stops each one really covers", () => {
    const stops = Array.from({ length: 23 }, (_, i) => ({ lat: 46.2382, lng: -63.15 - i * 0.01 }));
    const fromShop = mapsLinks(stops, shop);
    expect(fromShop.map((l) => l.url)).toEqual(mapsDirectionsUrls(stops, shop));
    expect(fromShop.map((l) => [l.first, l.last])).toEqual([[1, 10], [10, 20], [20, 23]]);
    const noStart = mapsLinks(stops);
    expect(noStart.map((l) => [l.first, l.last])).toEqual([[1, 11], [11, 21], [21, 23]]);
    // The numbers match each link's own origin and destination.
    fromShop.forEach((l, i) => expect(ends(l.url, stops, shop)).toEqual({ origin: i === 0 ? 0 : l.first, destination: l.last }));
    noStart.forEach((l) => expect(ends(l.url, stops)).toEqual({ origin: l.first, destination: l.last }));
    // Edges: one stop, and just over one link's worth.
    expect(mapsLinks(stops.slice(0, 1)).map((l) => [l.first, l.last])).toEqual([[1, 1]]);
    expect(mapsLinks(stops.slice(0, 11)).map((l) => [l.first, l.last])).toEqual([[1, 11]]);
    expect(mapsLinks(stops.slice(0, 12)).map((l) => [l.first, l.last])).toEqual([[1, 11], [11, 12]]);
    expect(mapsLinks(stops.slice(0, 11), shop).map((l) => [l.first, l.last])).toEqual([[1, 10], [10, 11]]);
    expect(mapsLinks([])).toEqual([]);
  });

  it("splits the day by person, unassigned last, with shared jobs on both routes", () => {
    const zoe = { id: "z", name: "Zoe" };
    const al = { id: "a", name: "Al" };
    const jobs = [
      { id: "1", assignees: [zoe] },
      { id: "2", assignees: [] },
      { id: "3", assignees: [al, zoe] },
      { id: "4", assignees: [al] },
    ];
    const groups = byPerson(jobs);
    expect(groups.map((g) => [g.person?.name ?? "Unassigned", g.jobs.map((j) => j.id).join("")])).toEqual([
      ["Al", "34"],
      ["Zoe", "13"],
      ["Unassigned", "2"],
    ]);
    expect(byPerson([{ id: "1", assignees: [al] }]).map((g) => g.person?.id)).toEqual(["a"]);
  });

  it("writes distances and link labels plainly", () => {
    expect(kmLabel(0)).toBe("0.0 km");
    expect(kmLabel(3.44)).toBe("3.4 km");
    expect(kmLabel(9.96)).toBe("10 km");
    expect(kmLabel(23.4)).toBe("23 km");
    expect(linkLabel({ url: "", first: 1, last: 3 }, 1)).toBe("Open in Google Maps");
    expect(linkLabel({ url: "", first: 10, last: 20 }, 3)).toBe("Stops 10–20");
  });
});

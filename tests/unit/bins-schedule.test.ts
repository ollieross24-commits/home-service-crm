import { describe, expect, it } from "vitest";
import { cleanDateFor, nextPickup, parseGeoJson, parseIcs, parseStreetCsv, parseWeekday, pickupDates, pointInShape, streetKey, zoneFor, type PickupZoneRule } from "@/lib/bins";

const weekly = (weekday: number, extra: Partial<PickupZoneRule> = {}): PickupZoneRule => ({ weekday, everyOtherWeek: false, anchorDate: null, dates: [], exceptions: [], ...extra });

describe("pickup days", () => {
  it("reads day names the way city data writes them", () => {
    expect(["Monday", "MON", "Tues.", "thur", "Week A Wednesday", "SAT"].map(parseWeekday)).toEqual([1, 1, 2, 4, 3, 6]);
    expect(parseWeekday("Mon/Thu")).toBeNull(); // ambiguous
    expect(parseWeekday("")).toBeNull();
  });

  it("finds the next pickup, every week or every other week, with holiday moves", () => {
    // 2026-12-07 is a Monday
    expect(nextPickup(weekly(3), "2026-12-07")).toBe("2026-12-09");
    expect(nextPickup(weekly(1), "2026-12-07")).toBe("2026-12-07"); // pickup today
    const biweekly = weekly(3, { everyOtherWeek: true, anchorDate: "2026-12-16" });
    expect(pickupDates(biweekly, "2026-12-07", 30)).toEqual(["2026-12-16", "2026-12-30"]);
    // Christmas Friday moves to Saturday; New Year's Friday is cancelled
    const fri = weekly(5, { exceptions: [{ date: "2026-12-25", movedTo: "2026-12-26" }, { date: "2027-01-01", movedTo: null }] });
    expect(pickupDates(fri, "2026-12-21", 14)).toEqual(["2026-12-26"]);
    expect(pickupDates(weekly(0, { dates: ["2026-12-01", "2026-12-20", "2027-01-03"] }), "2026-12-07", 30)).toEqual(["2026-12-20", "2027-01-03"]);
    expect(cleanDateFor("2026-12-09", 1)).toBe("2026-12-10");
  });
});

describe("zones", () => {
  const square = [[[46.0, -63.2], [46.0, -63.1], [46.1, -63.1], [46.1, -63.2]]] as [number, number][][];
  it("places addresses by outline, then by street name", () => {
    expect(pointInShape([46.05, -63.15], square)).toBe(true);
    expect(pointInShape([46.2, -63.15], square)).toBe(false);
    expect(streetKey("12 North Main Street")).toBe("north main st");
    const zones = [
      { id: "a", shape: square, streets: null },
      { id: "b", shape: null, streets: ["Queen Street", "Elm Ave"] },
    ];
    expect(zoneFor({ lat: 46.05, lng: -63.15, line1: "1 Queen St" }, zones)).toBe("a");
    expect(zoneFor({ lat: null, lng: null, line1: "44 Queen St." }, zones)).toBe("b");
    expect(zoneFor({ lat: 47, lng: -63, line1: "9 Pine Rd" }, zones)).toBeNull();
  });
});

describe("importing a city's schedule", () => {
  it("reads GeoJSON areas with the pickup day in their properties", () => {
    const fc = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { ZONE: "North", COLLECTION_DAY: "TUESDAY" }, geometry: { type: "Polygon", coordinates: [[[-63.2, 46], [-63.1, 46], [-63.1, 46.1], [-63.2, 46]]] } },
        { type: "Feature", properties: { ZONE: "North", COLLECTION_DAY: "TUESDAY" }, geometry: { type: "Polygon", coordinates: [[[-63.0, 46], [-62.9, 46], [-62.9, 46.1], [-63.0, 46]]] } },
        { type: "Feature", properties: { ZONE: "South", SCHEDULE: "Bi-weekly Friday" }, geometry: { type: "Polygon", coordinates: [[[-63.2, 45], [-63.1, 45], [-63.1, 45.1], [-63.2, 45]]] } },
        { type: "Feature", properties: { ZONE: "Depot" }, geometry: { type: "Point", coordinates: [-63, 46] } },
      ],
    };
    const r = parseGeoJson(JSON.stringify(fc));
    expect(r.skipped).toBe(1);
    expect(r.zones.map((z) => [z.name, z.weekday, z.everyOtherWeek, z.shape?.length])).toEqual([
      ["North", 2, false, 2],
      ["South", 5, true, 1],
    ]);
    expect(r.zones[0].shape![0][0]).toEqual([46, -63.2]); // flipped to lat, lng
    expect(() => parseGeoJson("nope")).toThrow(/valid GeoJSON/);
  });

  it("reads a street list and a calendar file", () => {
    const csv = parseStreetCsv("Street,Collection Day\nQueen St,Monday\nElm Ave,monday\nPine Rd,Thursday (every other week)\nBad Rd,\n");
    expect(csv.zones.map((z) => [z.name, z.weekday, z.everyOtherWeek, z.streets])).toEqual([
      ["Monday pickup", 1, false, ["Queen St", "Elm Ave"]],
      ["Thursday (every other week) pickup", 4, true, ["Pine Rd"]],
    ]);
    expect(csv.skipped).toBe(1);
    const ics = parseIcs("BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20261209\nSUMMARY:Garbage & Recycling\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20261216T070000\nSUMMARY:Garbage\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20261218\nSUMMARY:Council meeting\nEND:VEVENT\nEND:VCALENDAR", "Ward 3");
    expect(ics.zones[0]).toMatchObject({ name: "Ward 3", dates: ["2026-12-09", "2026-12-16"] });
    expect(ics.skipped).toBe(1);
  });
});

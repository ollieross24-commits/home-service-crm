import { describe, expect, it } from "vitest";
import { createCustomer } from "@/server/domain/customers";
import { binSchedule, deleteZone, importZones, listZones, saveBinSettings, saveZone } from "@/server/domain/bins";
import { addDays, weekdayOf } from "@/lib/bins";
import { addMember, createOrgWithOwner } from "../support/factories";

const square = (lat: number, lng: number) => [[[lat, lng], [lat, lng + 0.02], [lat + 0.02, lng + 0.02], [lat + 0.02, lng]]] as [number, number][][];

describe("bin pickup schedule", () => {
  it("places customers in areas by outline or street and sets their clean day after pickup", async () => {
    const o = await createOrgWithOwner("Clean Cans", ["bin_cleaning"]);
    const inside = await createCustomer.orThrow(o.actor, { firstName: "Ivy", lastName: "Inside", address: { line1: "5 Maple Dr", city: "Charlottetown", province: "PE", lat: 46.01, lng: -63.19 } } as never);
    await createCustomer.orThrow(o.actor, { firstName: "Sam", lastName: "Street", address: { line1: "44 Queen Street", city: "Charlottetown", province: "PE" } } as never);
    await createCustomer.orThrow(o.actor, { firstName: "Out", lastName: "Side", address: { line1: "1 Far Rd", city: "Summerside", province: "PE", lat: 46.4, lng: -63.8 } } as never);

    const north = await saveZone.orThrow(o.actor, { name: "North", weekday: 2, everyOtherWeek: false, shape: square(46.0, -63.2), dates: [], exceptions: [] });
    await saveZone.orThrow(o.actor, { name: "Downtown", weekday: 4, everyOtherWeek: false, streets: ["Queen St"], dates: [], exceptions: [] });

    let s = await binSchedule(o.actor);
    expect(s.outside).toBe(1);
    expect(s.stops.map((x) => [x.name, weekdayOf(x.pickup), x.pickup === x.clean])).toEqual(
      expect.arrayContaining([
        ["Ivy Inside", 2, true],
        ["Sam Street", 4, true],
      ]),
    );
    expect(s.stops.find((x) => x.customerId === inside.id)!.zoneId).toBe(north.id);

    // cleaned the day after pickup
    await saveBinSettings.orThrow(o.actor, { cleanOffsetDays: 1 });
    s = await binSchedule(o.actor);
    const ivy = s.stops.find((x) => x.name === "Ivy Inside")!;
    expect(ivy.clean).toBe(addDays(ivy.pickup, 1));
    expect(s.calendar.find((c) => c.name === "North")!.pickups.length).toBeGreaterThanOrEqual(2);

    // every other week needs a known date
    const bad = await saveZone(o.actor, { name: "Alt", weekday: 3, everyOtherWeek: true, dates: [], exceptions: [] });
    expect(bad.ok).toBe(false);

    await deleteZone.orThrow(o.actor, { id: north.id });
    expect((await listZones(o.actor)).map((z) => z.name)).toEqual(["Downtown"]);
  });

  it("imports a city file, keeps businesses apart, and only managers change areas", async () => {
    const o = await createOrgWithOwner("Bin Bros", ["bin_cleaning"]);
    const other = await createOrgWithOwner("Other Bins", ["bin_cleaning"]);
    const r = await importZones.orThrow(o.actor, { fileName: "streets.csv", text: "Street,Day\nQueen St,Mon\nElm Ave,Friday\n", replace: false });
    expect(r.added).toBe(2);
    const bad = await importZones(o.actor, { fileName: "zones.geojson", text: "{}", replace: false });
    expect(bad.ok).toBe(false);
    await importZones.orThrow(o.actor, { fileName: "Ward 3.ics", text: "BEGIN:VEVENT\nDTSTART:20261209\nSUMMARY:Garbage\nEND:VEVENT", replace: true });
    expect((await listZones(o.actor)).map((z) => [z.name, z.dates])).toEqual([["Ward 3", ["2026-12-09"]]]);
    expect(await listZones(other.actor)).toEqual([]);

    const tech = await addMember(o.actor, "technician", "Tina Tech");
    const denied = await saveZone(tech.actor, { name: "Mine", weekday: 1, everyOtherWeek: false, dates: [], exceptions: [] });
    expect(denied.ok).toBe(false);
  });
});

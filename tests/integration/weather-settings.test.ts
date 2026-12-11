import { describe, expect, it } from "vitest";
import { getOrganization, setWeatherRules } from "@/server/domain/organizations";
import { wxRules } from "@/lib/weather";
import { addMember, createOrgWithOwner } from "../support/factories";

const saved = async (actor: Parameters<typeof getOrganization>[0]) => (await getOrganization(actor)).settings.weather;

describe("weather warning settings", () => {
  it("stores only what differs from the trade, so matching limits keep following it", async () => {
    const o = await createOrgWithOwner("Wet Washes", ["exterior_cleaning"]);
    // Exterior cleaning warns at 3 mm, 40 km/h and below 0°.
    await setWeatherRules.orThrow(o.actor, { on: true, rainMm: 3, windKmh: 40, coldC: 0 });
    expect(await saved(o.actor)).toEqual({});

    await setWeatherRules.orThrow(o.actor, { on: true, rainMm: 5, windKmh: 40, coldC: -3 });
    expect(await saved(o.actor)).toEqual({ rainMm: 5, coldC: -3 });
    expect(wxRules(["exterior_cleaning"], await saved(o.actor))).toEqual({ rainMm: 5, windKmh: 40, coldC: -3 });
  });

  it("treats a blank limit as never, and off as no warnings at all", async () => {
    const o = await createOrgWithOwner("Dry Washes", ["exterior_cleaning"]);
    await setWeatherRules.orThrow(o.actor, { on: true, rainMm: null, windKmh: 40, coldC: 0 });
    expect(await saved(o.actor)).toEqual({ rainMm: null });
    expect(wxRules(["exterior_cleaning"], await saved(o.actor))).toEqual({ rainMm: null, windKmh: 40, coldC: 0 });

    // Off keeps the limits for when it's turned back on.
    await setWeatherRules.orThrow(o.actor, { on: false, rainMm: null, windKmh: 40, coldC: 0 });
    expect(await saved(o.actor)).toEqual({ off: true, rainMm: null });
    expect(wxRules(["exterior_cleaning"], await saved(o.actor))).toBeNull();
  });

  it("keeps the business's other settings", async () => {
    const o = await createOrgWithOwner("Busy Washes");
    const before = (await getOrganization(o.actor)).settings;
    await setWeatherRules.orThrow(o.actor, { on: true, rainMm: 8, windKmh: 40, coldC: 0 });
    const { weather, ...rest } = (await getOrganization(o.actor)).settings;
    expect(weather).toEqual({ rainMm: 8 });
    const { weather: _old, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
  });

  it("gives indoor trades no defaults, so any limit set is stored", async () => {
    const o = await createOrgWithOwner("Snack Co", ["vending"]);
    await setWeatherRules.orThrow(o.actor, { on: true, rainMm: null, windKmh: 60, coldC: null });
    expect(await saved(o.actor)).toEqual({ windKmh: 60 });
    expect(wxRules(["vending"], await saved(o.actor))).toEqual({ rainMm: null, windKmh: 60, coldC: null });
  });

  it("refuses limits out of range, and staff who can't manage settings", async () => {
    const o = await createOrgWithOwner("Strict Washes");
    const bad = await setWeatherRules(o.actor, { on: true, rainMm: 0.1, windKmh: 400, coldC: 0 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe("VALIDATION");
      expect(bad.error.fieldErrors?.rainMm?.[0]).toBe("At least 0.5 mm");
      expect(bad.error.fieldErrors?.windKmh?.[0]).toBe("At most 150 km/h");
    }
    expect(await saved(o.actor)).toBeUndefined();

    const tech = await addMember(o.actor, "technician", "Tom Tech");
    const denied = await setWeatherRules(tech.actor, { on: false, rainMm: null, windKmh: null, coldC: null });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe("FORBIDDEN");
    expect(await saved(o.actor)).toBeUndefined();
  });
});

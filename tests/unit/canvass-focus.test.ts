import { describe, expect, it } from "vitest";
import { focusPoint } from "@/lib/canvass";

describe("knock nearby: where the door map opens", () => {
  it("reads the job's spot from the link, at street level unless asked", () => {
    expect(focusPoint({ lat: "46.2345", lng: "-63.1311" })).toEqual({ lat: 46.2345, lng: -63.1311, zoom: 18 });
    expect(focusPoint({ lat: "46.2", lng: "-63.1", z: "12" })?.zoom).toBe(12);
    expect(focusPoint({ lat: "46.2", lng: "-63.1", z: "25" })?.zoom).toBe(19);
    expect(focusPoint({ lat: "46.2", lng: "-63.1", z: "1" })?.zoom).toBe(3);
    expect(focusPoint({ lat: "46.2", lng: "-63.1", z: "close" })?.zoom).toBe(18);
  });

  it("ignores anything that isn't a real place", () => {
    expect(focusPoint({})).toBeNull();
    expect(focusPoint({ lat: "46.2" })).toBeNull();
    expect(focusPoint({ lat: "", lng: "-63.1" })).toBeNull();
    expect(focusPoint({ lat: " ", lng: "-63.1" })).toBeNull();
    expect(focusPoint({ lat: "north", lng: "-63.1" })).toBeNull();
    expect(focusPoint({ lat: "91", lng: "-63.1" })).toBeNull();
    expect(focusPoint({ lat: "46.2", lng: "-181" })).toBeNull();
    expect(focusPoint({ lat: "0", lng: "0" })).toBeNull();
    expect(focusPoint({ lat: ["46.2", "46.3"], lng: "-63.1" })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { FORM_CSS, FORM_PRESETS, designAttrs, designVars } from "@/lib/form-embed";
import { GET as embedScript } from "@/app/embed.js/route";

describe("website form design", () => {
  it("defaults give the plain light look", () => {
    const v = designVars({});
    expect(v["--sqf-bg"]).toBe("#ffffff");
    expect(v["--sqf-gap"]).toBe("14px");
    expect(v["--sqf-fs"]).toBe("15px");
    expect(designAttrs({})).toEqual({ "data-field": "outline", "data-card": "plain", "data-btn": "solid", "data-bg": "fill" });
  });

  it("custom colours, transparent background, spacing and text size apply; bad colours are ignored", () => {
    const v = designVars({ background: "transparent", textColor: "#223344", density: "roomy", textSize: "large", fieldStyle: "filled" });
    expect(v["--sqf-bg"]).toBe("transparent");
    expect(v["--sqf-ink"]).toBe("#223344");
    expect(v["--sqf-muted"]).toContain("color-mix");
    expect(v["--sqf-field"]).toContain("color-mix");
    expect(v["--sqf-gap"]).toBe("20px");
    expect(v["--sqf-pad"]).toBe("32px");
    expect(v["--sqf-fs"]).toBe("17px");
    expect(designAttrs({ background: "transparent", button: "pill", card: "shadow" })).toMatchObject({ "data-bg": "clear", "data-btn": "pill", "data-card": "shadow" });
    expect(designVars({ background: "red", textColor: "javascript:1", accentColor: "nope" })["--sqf-bg"]).toBe("#ffffff");
    expect(designVars({ accentColor: "nope" })["--sqf-accent"]).toBe("#0f766e");
  });

  it("presets are complete and the stylesheet keys on every option", () => {
    expect(FORM_PRESETS.length).toBeGreaterThanOrEqual(5);
    for (const p of FORM_PRESETS) expect(Object.keys(p.design).sort()).toEqual(["background", "button", "card", "corners", "density", "fieldStyle", "textColor", "textSize", "theme"]);
    for (const key of ["data-card=outlined", "data-card=shadow", "data-btn=outline", "data-btn=pill", "data-bg=clear"]) expect(FORM_CSS).toContain(key);
  });

  it("the embed script draws the same options as the preview", async () => {
    const js = await embedScript(new Request("https://app.test/embed.js")).text();
    for (const k of ["--sqf-gap", "--sqf-pad", "--sqf-fs", "data-card", "data-btn", "data-bg", "d.textColor", "d.background"]) expect(js).toContain(k);
  });
});

import { describe, expect, it } from "vitest";
import { HEARD_OPTIONS, aiInstructions, heardSource, readOpenAnswers } from "@/lib/ad-pages";

const sources = [["google", "Google"], ["facebook", "Facebook"], ["instagram", "Instagram"], ["referral", "Referral"], ["door_knock", "Door Knock"], ["repeat", "Repeat customer"], ["website", "Website"], ["custom_flyer_x1", "Flyer"]].map(([key, name]) => ({ key, name }));

describe("ad pages", () => {
  it("matches an answer to a lead source, and doesn't guess", () => {
    const key = (a: string) => heardSource(a, sources)?.key ?? null;
    expect(HEARD_OPTIONS.map(key)).toEqual(["google", "facebook", "instagram", "referral", null, "door_knock", "repeat", null]);
    expect(key("flyer")).toBe("custom_flyer_x1");
    expect(key("My neighbor showed me your Facebook")).toBeNull();
    expect(key("big truck")).toBeNull();
  });

  it("sorts an AI's own questions from the fields Squall knows", () => {
    const r = readOpenAnswers({ "Phone Number": "902 555 0101", fullName: "Ann Lee", roof_type: "Metal", "Any pets?": true, services: ["Windows"], extras: { deck: "yes", none: "" }, blank: "", _page: "https://x.test", utm_source: "fb", email: "a@b.ca", "E-mail address": "other@b.ca" });
    expect(r.data).toEqual({ phone: "902 555 0101", name: "Ann Lee", services: ["Windows"], _page: "https://x.test", utm_source: "fb", email: "a@b.ca" });
    expect(r.extra).toEqual([{ label: "Roof type", answer: "Metal" }, { label: "Any pets?", answer: "Yes" }, { label: "Extras", answer: "deck: yes" }, { label: "E-mail address", answer: "other@b.ca" }]);
    expect(readOpenAnswers(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`q ${i}`, "x"]))).extra).toHaveLength(60);
  });

  it("tells the AI the offer, the address and only asks for consent when wanted", () => {
    const p = { submitUrl: "https://s.test/api/forms/abc", orgName: "Ross' Washes" };
    const on = aiInstructions({ ...p, settings: { brief: "Gutters for $99", askConsent: true } });
    expect(on).toContain("Gutters for $99");
    expect(on).toContain(p.submitUrl);
    expect(on).toContain("marketingConsent");
    expect(aiInstructions({ ...p, settings: {} })).not.toContain("marketingConsent");
  });
});

import { describe, expect, it } from "vitest";
import { etaMinutes, onMyWayMessage, smsLink } from "@/lib/on-my-way";

describe("on my way text", () => {
  it("estimates drive time from the straight-line distance, rounded up to 5 minutes, never under 5", () => {
    const a = { lat: 46.2382, lng: -63.1311 };
    expect(etaMinutes(a, a)).toBe(5);
    const b = { lat: 46.2382, lng: -63.0311 }; // about 7.7 km east
    const m = etaMinutes(a, b);
    expect(m % 5).toBe(0);
    expect(m).toBeGreaterThanOrEqual(15);
    expect(m).toBeLessThanOrEqual(25);
  });

  it("writes the message with first names, the address and the estimate", () => {
    const base = { customerName: "Jane Smith", techName: "Tara Tech", company: "Ross' Washes", address: "44 Queen St", etaMinutes: 15 };
    expect(onMyWayMessage(base)).toBe("Hi Jane, it's Tara from Ross' Washes. I'm on my way to 44 Queen St and should be there in about 15 minutes.");
    expect(onMyWayMessage({ ...base, etaMinutes: null, address: null })).toBe("Hi Jane, it's Tara from Ross' Washes. I'm on my way.");
    expect(onMyWayMessage({ ...base, late: true })).toBe("Hi Jane, it's Tara from Ross' Washes. I'm running a bit behind and should be there in about 15 minutes. Sorry for the wait!");
  });

  it("builds an sms link that opens the message app with the text filled in", () => {
    expect(smsLink("+19025550100", "Hi & bye?")).toBe("sms:+19025550100?&body=Hi%20%26%20bye%3F");
  });
});

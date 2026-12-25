import { describe, expect, it } from "vitest";
import { brokenButton, prospectVars } from "@/lib/outbound-messages";
import { readyMessages } from "@/lib/ready-messages";

/** The least a prospect and a sender can have on record. */
const known = [...Object.entries(prospectVars({ contactName: null, company: "Acme", city: null, niche: null, custom: {} }, { name: "Sal", company: "Agency", phone: null }))].filter(([, v]) => v).map(([k]) => k);

describe("ready-made messages", () => {
  it.each([["email", null], ["email", "intro"], ["sms", null], ["sms", "intro"]] as const)("%s with booking page %s can go out as they are", (channel, book) => {
    const all = readyMessages(channel, book);
    expect(all.length).toBeGreaterThan(5);
    expect(new Set(all.map((m) => m.name)).size).toBe(all.length);
    for (const m of all) {
      const tags = [...`${m.subject}\n${m.body}`.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((x) => x[1]);
      for (const t of tags) expect([...known, "website_report", "portal_link", ...(book ? [`book.${book}`] : [])], m.name).toContain(t);
      expect(brokenButton(m.body)).toBeNull();
      expect(m.body).not.toMatch(/%|\bTODO\b|—/);
      if (channel === "sms") expect(m.body.length).toBeLessThan(240);
      else expect(m.subject).toBeTruthy();
    }
    expect(all.some((m) => m.body.includes("{{book."))).toBe(book !== null);
  });
});

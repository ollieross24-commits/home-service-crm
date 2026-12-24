import { describe, expect, it } from "vitest";
import { buildIcs, foldLine, icsText } from "@/lib/ics";

describe("calendar file", () => {
  it("escapes backslashes, commas, semicolons and line breaks", () => {
    expect(icsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });

  it("folds long lines at 75 octets and never splits a character", () => {
    const line = "DESCRIPTION:" + "é".repeat(80);
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, p] of parts.entries()) {
      if (i > 0) expect(p.startsWith(" ")).toBe(true);
      expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    }
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
    expect(foldLine("SHORT:line")).toBe("SHORT:line");
  });

  it("writes a valid calendar with CRLF line endings, UTC times and a stable UID", () => {
    const now = new Date("2026-12-11T15:00:00Z");
    const ics = buildIcs("Ross, Washes jobs", [{ uid: "job-1@squall", start: new Date("2026-12-14T15:00:00Z"), end: new Date("2026-12-14T16:30:00Z"), summary: "House wash: Jane Smith", location: "44 Queen St, Charlottetown", description: "Job #12\nPhone: 902 555 0100" }], now);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).not.toMatch(/[^\r]\n/);
    expect(ics).toContain("X-WR-CALNAME:Ross\\, Washes jobs");
    expect(ics).toContain("UID:job-1@squall\r\n");
    expect(ics).toContain("DTSTAMP:20261211T150000Z\r\n");
    expect(ics).toContain("DTSTART:20261214T150000Z\r\n");
    expect(ics).toContain("DTEND:20261214T163000Z\r\n");
    expect(ics).toContain("LOCATION:44 Queen St\\, Charlottetown\r\n");
    expect(ics).toContain("DESCRIPTION:Job #12\\nPhone: 902 555 0100\r\n");
  });

  it("gives an event with no usable end an hour", () => {
    const s = new Date("2026-12-14T15:00:00Z");
    expect(buildIcs("x", [{ uid: "a", start: s, end: s, summary: "s" }])).toContain("DTEND:20261214T160000Z");
  });
});

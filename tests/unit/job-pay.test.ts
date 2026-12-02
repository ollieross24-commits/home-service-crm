import { describe, expect, it } from "vitest";
import { payOnJob } from "@/server/domain/jobs/profit";
import { buildAgreementPdf } from "@/server/domain/plans/agreement-pdf";

const rate = (kind: string, amount: number, from = "2026-01-01", to: string | null = null) =>
  ({ id: kind, organizationId: "o", userId: "u", kind, amount, effectiveFrom: from, effectiveTo: to, note: null, createdBy: null, createdAt: new Date() }) as never;

describe("payOnJob", () => {
  const job = { netCents: 40000, crewSize: 2, assigned: true, sold: false, day: "2026-06-01", onSiteMinutes: 90 };

  it("splits a job percent across the crew and adds a flat rate", () => {
    const lines = payOnJob([rate("job_percent", 3000), rate("per_job", 1500)], job);
    // 30% of half of $400 = $60, plus $15 flat
    expect(lines.reduce((s, l) => s + l.cents, 0)).toBe(7500);
  });

  it("pays commission only to the person who sold it", () => {
    expect(payOnJob([rate("commission_percent", 1000)], job)).toEqual([]);
    const sold = payOnJob([rate("commission_percent", 1000)], { ...job, assigned: false, sold: true });
    expect(sold[0].cents).toBe(4000);
  });

  it("pays hourly for time on site", () => {
    const lines = payOnJob([rate("hourly", 2400)], job);
    expect(lines[0].cents).toBe(3600);
  });

  it("tags hourly pay apart from commission, so commission per hour leaves it out", () => {
    const lines = payOnJob([rate("hourly", 2400), rate("job_percent", 3000)], job);
    expect(lines.filter((l) => l.kind === "commission").map((l) => l.cents)).toEqual([6000]);
    expect(lines.filter((l) => l.kind === "hourly").map((l) => l.cents)).toEqual([3600]);
  });

  it("uses the rate in effect on the day of the job", () => {
    const lines = payOnJob([rate("per_job", 1000, "2026-01-01", "2026-05-01"), rate("per_job", 2000, "2026-05-01")], job);
    expect(lines[0].cents).toBe(2000);
  });
});

describe("buildAgreementPdf", () => {
  it("makes a PDF from the signed text, including characters standard fonts lack", async () => {
    const bytes = await buildAgreementPdf({
      companyName: "Ross' Washes",
      customerName: "Jane Smith",
      title: "Biannual plan agreement",
      body: "# Maintenance Agreement\n\nWe’ll wash your windows twice a year — spring and fall.\n\n- Visit 1\n- Visit 2 🙂",
      signerName: "Jane Smith",
      signedAt: new Date("2026-06-01T15:00:00Z"),
      timezone: "America/Halifax",
      ip: "203.0.113.4",
      documentHash: "a".repeat(64),
      signaturePng: null,
      offline: false,
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(bytes.byteLength).toBeGreaterThan(800);
  });
});

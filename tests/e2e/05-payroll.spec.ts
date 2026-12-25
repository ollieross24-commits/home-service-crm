import { formatDay } from "../../src/lib/dates";
import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1";

// Made-up, round numbers so the result is easy to check by hand — NOT real CRA rates.
const CA = {
  federal: { brackets: [{ threshold: 0, rate: 0.1, constant: 0 }], bpa: { max: 1_000_000, min: 1_000_000, reduceFrom: 1e12, reduceTo: 2e12 }, canadaEmploymentAmount: 100_000, lowestRate: 0.1 },
  cpp: { ympe: 6_000_000, yampe: 7_000_000, basicExemption: 350_000, rate: 0.06, baseRate: 0.05, firstAdditionalRate: 0.01, cpp2Rate: 0.04, maxContribution: 339_000, maxCpp2: 40_000 },
  ei: { maxInsurable: 6_000_000, rate: 0.02, maxPremium: 120_000, employerMultiplier: 1.4 },
};
const PE = { provincial: { brackets: [{ threshold: 0, rate: 0.05, constant: 0 }], bpa: 1_000_000, lowestRate: 0.05, reduction: null, vacation: [{ afterYears: 0, bps: 400 }] } };

function localDate(tz: string, offsetDays = 0) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + offsetDays * 86400_000));
}

test("time → pay rate → CRA rates → pay run → approve → pay → stub", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await signIn(page, OWNER.email, PW);
  const [org] = await db`select timezone from organizations limit 1`;
  const [me] = await db`select id from "user" where email = ${OWNER.email}`;
  const tz = org.timezone as string;
  const yesterday = localDate(tz, -1);
  const today = localDate(tz, 0);
  const monthAgo = localDate(tz, -30);

  // Employee details and pay rate
  await page.goto("/team");
  await page.getByRole("link", { name: OWNER.name }).click();
  await page.waitForURL(/\/team\/[0-9a-f-]+$/);
  await expect(page.getByLabel("Province of employment")).toHaveValue("PE");
  await page.getByLabel("Social Insurance Number").fill("130 692 544");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved").first()).toBeVisible();
  await page.getByLabel("$ per hour").fill("25");
  await page.getByLabel("Starts").fill(monthAgo);
  await page.getByRole("button", { name: "Set rate" }).click();
  await expect(page.getByRole("cell", { name: "$25.00/h" })).toBeVisible();

  // Manual time entry, then approve it
  await page.goto("/time");
  await page.getByRole("button", { name: "Add time" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Person").selectOption({ label: OWNER.name });
  await dlg.getByLabel("Clock in").fill(`${yesterday}T08:00`);
  await dlg.getByLabel("Clock out").fill(`${yesterday}T16:30`);
  await dlg.getByLabel("Unpaid break (minutes)").fill("30");
  await dlg.getByRole("button", { name: "Save" }).click();
  await expect(dlg).toBeHidden();
  await page.goto(`/time?week=${yesterday}`);
  await expect(page.getByRole("cell", { name: "8:00", exact: true })).toBeVisible();
  // time a manager enters is approved by them
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();

  // Pay run without verified rates: calculated, but can't be approved
  await page.goto("/payroll");
  await expect(page.getByText("Enter this year's CRA rates before approving payroll")).toBeVisible();
  await page.getByRole("button", { name: "New pay run" }).click();
  await page.getByLabel("Period start").fill(yesterday);
  await page.getByLabel("Period end").fill(yesterday);
  await page.getByLabel("Pay date").fill(today);
  await page.getByRole("button", { name: "Calculate" }).click();
  await page.waitForURL(/\/payroll\/[0-9a-f-]+$/);
  const runUrl = page.url();
  await expect(page.getByText("Deductions not calculated")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve pay run" })).toBeDisabled();

  // Enter and verify rate sets
  await page.goto("/payroll?tab=rates");
  for (const [btn, params] of [["Federal / CPP / EI", CA], ["Provincial", PE]] as const) {
    await page.getByRole("button", { name: btn }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Effective from").fill(`${today.slice(0, 4)}-01-01`);
    await d.getByLabel("Guide edition").fill("Test edition");
    await d.getByLabel("Parameters (JSON)").fill(JSON.stringify(params));
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d).toBeHidden();
  }
  await expect(page.getByText("Not verified")).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Verify" }).first().click();
    const d = page.getByRole("dialog");
    await d.getByRole("button", { name: "Mark verified" }).click();
    await expect(d.getByText(/Confirm you checked/).first()).toBeVisible(); // must tick the box
    await d.getByRole("checkbox").click();
    await d.getByRole("button", { name: "Mark verified" }).click();
    await expect(d).toBeHidden();
  }
  await expect(page.getByText(/Verified by/)).toHaveCount(2);

  // Recalculate: 8 h × $25 = $200 + 4% vacation = $208 gross
  await page.goto(runUrl);
  await page.getByRole("button", { name: "Recalculate" }).click();
  await expect(page.getByText("Deductions not calculated")).toBeHidden();
  await expect(page.getByText("$208.00").first()).toBeVisible();
  await page.getByRole("button", { name: "Approve pay run" }).click();
  await expect(page.getByRole("button", { name: "Record payment" })).toBeVisible();
  const [stub] = await db`select net_cents, gross_cents from pay_stubs where user_id = ${me.id}`;
  expect(Number(stub.gross_cents)).toBe(20800);
  expect(Number(stub.net_cents)).toBeLessThan(20800);
  const [locked] = await db`select count(*)::int as n from time_entries where locked_by_pay_run_id is not null`;
  expect(locked.n).toBe(1);

  await page.getByRole("button", { name: "Record payment" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/^Paid [A-Z][a-z]{2} \d{1,2}, \d{4}/)).toBeVisible();

  // Books, remittance and my stub
  const [bal] = await db`select coalesce(sum(debit_cents),0)::bigint as d, coalesce(sum(credit_cents),0)::bigint as c from journal_lines`;
  expect(Number(bal.d)).toBe(Number(bal.c));
  await page.goto("/payroll?tab=remittances");
  await expect(page.getByRole("button", { name: /Record payment|Overdue/ })).toBeVisible();
  await page.goto("/payroll?tab=mine");
  await expect(page.getByText(`Pay date ${formatDay(today)}`)).toBeVisible();
  await page.goto(`/time?week=${yesterday}`);
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
});

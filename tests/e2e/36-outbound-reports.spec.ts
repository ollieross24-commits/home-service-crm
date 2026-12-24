import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test("see what's working: switch the chart, the days and read each part", async ({ page }) => {
  test.setTimeout(120_000);
  const org = await signUpAgency(page, { name: "Rory Report", email: "rory@report.test", password: "reports-pass-123" }, "Tidewater Reports");
  await page.goto("/outbound/reports");
  await expect(page.getByText("Nothing in the last 30 days.")).toBeVisible();
  const [u] = await db`select id from "user" where email = 'rory@report.test'`;
  const [pipe] = await db`insert into outbound_pipelines (organization_id, name) values (${org}, 'Sales') returning id`;
  const [stage] = await db`insert into outbound_stages (organization_id, pipeline_id, name, color, probability, role) values (${org}, ${pipe.id}, 'Proposal', '#f59e0b', 60, 'proposal') returning id, pipeline_id`;
  const sources = ["CSV import", "CSV import", "CSV import", "Page: Free website review", "Booking page", "Referral"];
  const outcomes = ["no_answer", "voicemail", "no_answer", "gatekeeper", "callback", "voicemail", "not_interested", "meeting", "no_answer"];
  for (let i = 0; i < 48; i++) {
    const at = new Date(Date.now() - ((i * 7) % 30) * 86_400_000 - 3_600_000);
    const [p] = await db`insert into outbound_prospects (organization_id, company, source, owner_id, created_at) values (${org}, ${`Business ${i}`}, ${sources[i % 6]}, ${u.id}, ${at}) returning id`;
    for (let c = 0; c < (i % 4) + 1; c++) await db`insert into outbound_calls (organization_id, prospect_id, user_id, outcome, created_at) values (${org}, ${p.id}, ${u.id}, ${outcomes[(i + c) % 9]}, ${new Date(at.getTime() + c * 60_000)})`;
    if (i % 5 === 0) {
      const won = i % 10 === 0;
      await db`insert into outbound_deals (organization_id, prospect_id, pipeline_id, stage_id, name, status, monthly_cents, setup_fee_cents, lost_reason, closed_at) values (${org}, ${p.id}, ${stage.pipeline_id}, ${stage.id}, 'Deal', ${won ? "won" : "lost"}, ${19900 + i * 500}, 150000, ${won ? null : i % 15 === 0 ? "Too pricey" : "Went with someone else"}, ${new Date(Math.min(Date.now() - 1000, at.getTime() + 4 * 86_400_000))})`;
    }
    if (i % 3 === 0) await db`insert into outbound_messages (organization_id, prospect_id, channel, source, body, status, sent_at, opened_at, clicked_at) values (${org}, ${p.id}, ${i % 2 ? "sms" : "email"}, ${i % 4 ? "bulk" : "workflow"}, 'Hi', 'sent', ${at}, ${i % 2 ? null : at}, ${i % 9 ? null : at})`;
    if (i % 8 === 0) await db`insert into outbound_bookings (organization_id, prospect_id, host_id, title, starts_at, ends_at, status, created_at) values (${org}, ${p.id}, ${u.id}, 'Call', ${at}, ${new Date(at.getTime() + 1_800_000)}, ${i % 24 ? "done" : "no_show"}, ${at})`;
  }
  await page.goto("/outbound/reports");
  await expect(page.getByRole("group", { name: /^Calls made/ })).toBeVisible();
  await page.getByRole("group", { name: /^Calls made/ }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("status")).toContainText("reached");
  await shot(page, "rp-main");
  await page.getByRole("button", { name: /^Monthly value won/ }).click();
  await expect(page.getByRole("group", { name: /^Monthly value won/ })).toBeVisible();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByLabel("Days").selectOption({ label: "Last 12 months" });
  await page.waitForURL(/days=365/);
  await expect(page.getByText("Everyone added in the last 365 days")).toBeVisible();
  await expect(page.getByText("Too pricey")).toBeVisible();
  await shot(page, "rp-year");
  // Email isn't connected here, so the report can't be asked for by email yet.
  await expect(page.getByText("Squall can't send email yet. Connect email in Settings first.")).toBeVisible();
  await expect(page.getByLabel("Send it to me")).toBeDisabled();
});

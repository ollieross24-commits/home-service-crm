import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

test("owner lists a walkway client, plans a storm run, clears the walk and invoices it without emailing", async ({ page }) => {
  await db`update organizations set industries = case when 'snow_clearing' = any(industries) then industries else array_append(industries, 'snow_clearing') end where slug = (select slug from organizations order by created_at limit 1)`;
  const [{ n: emailsBefore }] = await db`select count(*)::int as n from outbound_emails where category not like 'notification.%'`;
  await signIn(page, OWNER.email, PW);
  await page.goto("/snow");
  await expect(page.getByRole("heading", { name: "Snow board" })).toBeVisible();

  await page.getByRole("button", { name: /Choose a customer/ }).click();
  await page.getByLabel("Search customers").fill("Jane");
  await page.getByRole("option", { name: /Jane Smith/ }).first().click();
  await page.getByLabel("Price per visit ($)").fill("35");
  await page.getByLabel("What to clear").fill("Front walk and three steps");
  await page.getByRole("button", { name: "Add to the snow list" }).click();
  await expect(page.getByText("Added to the snow list")).toBeVisible();
  await expect(page.getByRole("link", { name: "Jane Smith" })).toBeVisible();

  await page.getByRole("button", { name: /Plan run for 1 walk/ }).click();
  await expect(page.getByText("1 walk planned")).toBeVisible();
  await expect(page.getByText("0 of 1 cleared")).toBeVisible();
  // Doing it again adds nothing.
  await page.getByRole("button", { name: /Plan run for 1 walk/ }).click();
  await expect(page.getByText(/Nothing new to plan/)).toBeVisible();

  const [job] = await db`select id from jobs where title = 'Snow clearing' and deleted_at is null order by created_at desc limit 1`;
  await db`update jobs set status = 'completed', completed_at = now() where id = ${job.id}`;
  await page.reload();
  await expect(page.getByText("1 of 1 cleared")).toBeVisible();
  await expect(page.getByText(/1 cleared walk worth/)).toBeVisible();
  await page.getByRole("button", { name: "Make the invoices" }).click();
  await expect(page.getByText(/1 invoice made, none emailed/)).toBeVisible();
  await expect(page.getByText("Invoiced")).toBeVisible();

  const [{ n: emailsAfter }] = await db`select count(*)::int as n from outbound_emails where category not like 'notification.%'`;
  expect(emailsAfter).toBe(emailsBefore);
});

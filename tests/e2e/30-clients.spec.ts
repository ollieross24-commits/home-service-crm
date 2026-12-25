import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });

test("the agency makes a plan, opens an account for a won prospect, and the client joins it", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Sal Seller", email: "sal@seller.test", password: "seller-pass-123" }, "Seller Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, region, stage) values (${org}, 'Maple Washing', 'Mia Maple', 'mia@maple.test', 'NS', 'won') returning id`;

  await page.goto("/outbound/clients");
  await expect(page.getByText("Start with a plan")).toBeVisible();
  await shot(page, "clients-empty");
  await page.getByRole("button", { name: "New plan" }).click();
  await page.getByLabel("Plan name").fill("Growth");
  await page.getByLabel("Price a month").fill("197");
  await page.getByLabel("Setup fee, once").fill("500");
  await page.getByLabel("Most people").fill("5");
  await page.getByLabel("What's included, one per line").fill("Scheduling and invoices\nReview requests\nSetup done for you");
  await page.getByLabel("Let people sign up by themselves").click();
  await shot(page, "clients-plan-dialog");
  await page.getByRole("button", { name: "Save plan" }).click();
  await page.goto("/outbound/clients?tab=plans");
  const join = await page.getByRole("link", { name: /\/join\// }).getAttribute("href");
  await shot(page, "clients-plans");

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("link", { name: "Open an account" }).click();
  await expect(page.getByLabel("Business name")).toHaveValue("Maple Washing");
  await expect(page.getByLabel("Province")).toHaveValue("NS");
  await shot(page, "clients-new");
  await page.getByRole("button", { name: "Open account" }).click();
  const link = await page.getByLabel("Their link").inputValue();
  await shot(page, "clients-invite");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Not joined yet")).toBeVisible();

  const ctx = await browser.newContext();
  const mia = await ctx.newPage();
  await mia.goto(new URL(join!).pathname);
  await expect(mia.getByRole("heading", { name: "Growth" })).toBeVisible();
  await shot(mia, "join-page");
  await mia.goto(new URL(link).pathname);
  await expect(mia.getByRole("heading", { name: "Join Maple Washing" })).toBeVisible();
  await mia.getByLabel(/name/i).first().fill("Mia Maple");
  await mia.getByLabel(/password/i).first().fill("maple-pass-1234");
  await mia.getByRole("button", { name: /Create|Join|Accept/ }).first().click();
  await mia.waitForURL(/dashboard|welcome|onboarding/);
  await mia.goto("/settings/plan");
  await expect(mia.getByText("$197")).toBeVisible();
  await expect(mia.getByText(/Your plan comes from Seller Agency/)).toBeVisible();
  await shot(mia, "client-plan");
  await ctx.close();

  await page.goto("/outbound/clients");
  await expect(page.getByText("Free trial", { exact: true })).toBeVisible();
  await shot(page, "clients");
});

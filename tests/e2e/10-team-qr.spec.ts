import { expect, test } from "@playwright/test";
import { db, OWNER, signIn, signOut } from "./support";

test.describe.configure({ mode: "serial" });
const TECH = { email: "keegan@rosswashes.test", password: "keegan-password-1" };

test("a tracked QR code counts scans and tags the lead with its offer", async ({ page, browser }) => {
  await signIn(page, OWNER.email, OWNER.password);
  await page.goto("/settings/quote-form");
  await page.getByRole("button", { name: "New code" }).click();
  await page.getByLabel("Name").fill("Main St yard sign");
  await page.getByLabel("Offer on the sign (optional)").fill("$50 off your first wash");
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByText("Main St yard sign")).toBeVisible();
  const [link] = await db`select id, code from tracking_links where name = 'Main St yard sign'`;

  // someone scans the printed code with their phone
  const ctx = await browser.newContext();
  const phone = await ctx.newPage();
  await phone.goto(`/r/${link.code}`);
  await expect(phone).toHaveURL(new RegExp(`t=${link.code}`));
  await phone.getByLabel("Your name").fill("Sign Scanner");
  await phone.getByLabel("Phone").fill("902-555-0188");
  await phone.getByRole("button", { name: /quote/i }).click();
  await expect(phone.getByText(/Thanks! We got your request/)).toBeVisible();
  await ctx.close();

  const [lead] = await db`select tracking_link_id, message, utm_campaign from leads where display_name = 'Sign Scanner'`;
  expect(lead.tracking_link_id).toBe(link.id);
  expect(lead.message).toContain("$50 off your first wash");
  expect(lead.utm_campaign).toBe("Main St yard sign");

  await page.reload();
  const row = page.getByRole("listitem").filter({ hasText: "Main St yard sign" });
  await expect(row.getByText("Scans").locator("..")).toContainText("1");
  await expect(row.getByText("Leads").locator("..")).toContainText("1");
});

test("a new hire signs the agreement and ticks off training from their phone", async ({ page }) => {
  await signIn(page, OWNER.email, OWNER.password);
  await page.goto("/team");
  await page.getByRole("tab", { name: "Onboarding" }).click();
  await page.getByRole("tab", { name: "Agreements" }).click();
  await page.getByRole("button", { name: "Add agreement" }).first().click();
  await page.getByRole("dialog").getByLabel("Title").fill("Contractor agreement");
  await page.getByRole("dialog").getByLabel("Agreement text").fill("I agree to wear safety gear on every ladder job.");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await signOut(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email").fill(TECH.email);
  await page.getByLabel("Password").fill(TECH.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/(dashboard|field)/);
  await page.goto("/field");
  await page.getByRole("link", { name: /to finish before you start/i }).click();
  await page.waitForURL(/\/onboarding$/);
  await expect(page.getByText("I agree to wear safety gear")).toBeVisible();
  await page.getByLabel("Type your full name to sign").fill("Keegan Woikin");
  await page.getByRole("button", { name: "Sign" }).click();
  await expect(page.getByText(/Signed as Keegan Woikin/)).toBeVisible();
  const [c] = await db`select signed_name, signed_body from onboarding_completions order by completed_at desc limit 1`;
  expect(c.signed_name).toBe("Keegan Woikin");
  expect(c.signed_body).toContain("safety gear");
});

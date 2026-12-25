import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });

test("a customer rates the business from the shared link: low ones say why, high ones go to Google", async ({ page, browser }) => {
  await signUpAgency(page, { name: "Rita Rated", email: "rita@rated.test", password: "rated-pass-123" }, "Rated Washing");
  await page.goto("/reviews");
  await expect(page.getByText("Add your Google review link")).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).last().click();
  await page.getByLabel("Google review link").fill("https://g.page/r/test/review");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Add your Google review link")).toHaveCount(0);
  await page.getByRole("button", { name: "Link and QR code" }).click();
  const link = await page.getByLabel("Your rating link").inputValue();
  await shot(page, "reviews-share");

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto(new URL(link).pathname);
  await expect(visitor.getByRole("heading", { name: "How did Rated Washing do?" })).toBeVisible();
  await shot(visitor, "rate-start");
  await visitor.getByRole("radio", { name: /^2 stars/ }).click();
  await visitor.waitForURL(/\/rate\/[A-Za-z0-9_-]{16}$/);
  await visitor.getByLabel("What went wrong?").fill("They left streaks on the back windows.");
  await visitor.getByText("Please contact me about it").click();
  await visitor.getByLabel("Your name").fill("Pat Visitor");
  await visitor.getByLabel("Phone or email").fill("902-555-0177");
  await shot(visitor, "rate-low");
  await visitor.getByRole("button", { name: "Send to Rated Washing" }).click();
  await expect(visitor.getByRole("heading", { name: "Thanks for telling Rated Washing" })).toBeVisible();
  await expect(visitor.getByRole("link", { name: "Leave a Google review" })).toBeVisible();

  await visitor.goto(new URL(link).pathname);
  await visitor.getByRole("radio", { name: /^5 stars/ }).click();
  await expect(visitor.getByRole("link", { name: "Leave a Google review" })).toHaveAttribute("href", "https://g.page/r/test/review");
  await shot(visitor, "rate-good");
  await ctx.close();

  await page.goto("/reviews?show=low");
  await expect(page.getByText("They left streaks on the back windows.")).toBeVisible();
  await page.goto("/reviews");
  await shot(page, "reviews");
  await page.getByRole("button", { name: "Sorted" }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  expect((await db`select count(*)::int as n from tasks where source_key like 'review:%' and completed_at is not null`)[0].n).toBe(1);
});

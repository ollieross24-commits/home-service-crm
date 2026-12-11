import { expect, test } from "@playwright/test";
import { OWNER, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

test("a team member makes a private calendar link, it serves their jobs, and turning it off kills it", async ({ page, request }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/account");
  const make = page.getByRole("button", { name: "Make my calendar link" });
  if (await make.count()) await make.click();
  const box = page.getByRole("textbox", { name: "Calendar link" });
  await expect(box).toBeVisible();
  const url = new URL(await box.inputValue());

  const feed = await request.get(url.pathname);
  expect(feed.status()).toBe(200);
  expect(feed.headers()["content-type"]).toContain("text/calendar");
  const body = await feed.text();
  expect(body.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  expect(body).toContain("BEGIN:VEVENT");
  expect(body).not.toMatch(/\$\d|total|price/i);

  // A new link replaces the old one.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Make a new link" }).click();
  await expect.poll(async () => new URL(await box.inputValue()).pathname).not.toBe(url.pathname);
  expect((await request.get(url.pathname)).status()).toBe(404);

  const fresh = new URL(await box.inputValue());
  expect((await request.get(fresh.pathname)).status()).toBe(200);
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Make my calendar link" })).toBeVisible();
  expect((await request.get(fresh.pathname)).status()).toBe(404);
});

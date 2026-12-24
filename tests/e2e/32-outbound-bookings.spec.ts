import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("make a booking page, a stranger books, moves and cancels, and the team books too", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Bo Booker", email: "bo@booker.test", password: "booker-pass-123" }, "Booker Agency");
  await page.goto("/outbound/bookings");
  await shot(page, "bookings-empty");
  await page.getByRole("button", { name: "New booking page" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill("15-minute intro call");
  await page.getByLabel("What it's about").fill("A quick look at how you get jobs now, and whether we can help.");
  await page.getByLabel("Minutes", { exact: true }).fill("15");
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByLabel("Question 1", { exact: true }).fill("What do you want more of?");
  await shot(page, "bookings-type");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  const slug = (await db`select slug from outbound_booking_types where organization_id = ${org}`)[0].slug;

  const ctx = await browser.newContext({ timezoneId: "America/Vancouver" });
  const g = await ctx.newPage();
  await g.goto(`/b/${slug}`);
  await expect(g.getByText("Times are in Vancouver time.")).toBeVisible();
  const times = g.getByRole("group", { name: "Free times" }).getByRole("button");
  await times.nth(1).click();
  await shot(g, "book-times");
  await g.getByRole("button", { name: /^Continue with/ }).click();
  await g.getByRole("button", { name: "Book it" }).click();
  await expect(g.getByText("Enter your name").first()).toBeVisible();
  await g.getByLabel(/Your name/).fill("Gail Guest");
  await g.getByLabel("Business name").fill("Gail's Gutters");
  await g.getByLabel(/^Email/).fill("gail@gutters.test");
  await g.getByLabel(/^Phone/).fill("(604) 555-0134");
  await g.getByLabel("What do you want more of?").fill("Gutter guard jobs");
  await shot(g, "book-form");
  await g.getByRole("button", { name: "Book it" }).click();
  await expect(g.getByRole("heading", { name: "You're booked" })).toBeVisible();
  await expect(g.getByText("We'll call you at (604) 555-0134.")).toBeVisible();
  await shot(g, "book-done");
  await g.getByRole("button", { name: "Move it" }).click();
  await g.getByRole("group", { name: "Free times" }).getByRole("button").nth(3).click();
  await g.getByRole("button", { name: /^Move to/ }).click();
  await expect(g.getByRole("button", { name: /^Move to/ })).toBeHidden();
  const ics = await g.request.get(`${new URL(g.url()).pathname}/ics`);
  expect(await ics.text()).toContain("BEGIN:VEVENT");

  await page.goto("/outbound/bookings");
  await expect(page.getByRole("link", { name: "Gail Guest" })).toBeVisible();
  await shot(page, "bookings-list");
  await page.getByRole("link", { name: "Gail Guest" }).click();
  await expect(page.getByText("They moved 15-minute intro call")).toBeVisible();
  await page.getByRole("button", { name: "Book one" }).click();
  await page.getByRole("group", { name: "Free times" }).getByRole("button").first().click();
  await shot(page, "bookings-team");
  await page.getByRole("button", { name: /^Book [A-Z]/ }).click();
  await expect(page.getByText("Meeting booked", { exact: true }).first()).toBeVisible();

  await g.getByRole("button", { name: "Cancel it" }).click();
  await g.getByRole("button", { name: "Cancel the meeting" }).click();
  await expect(g.getByRole("heading", { name: "This meeting is canceled" })).toBeVisible();
  await ctx.close();
});
